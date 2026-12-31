// Package edge talks to the Action-Delay-API edge workers over NATS request/reply.
package edge

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/url"
	"strings"
	"time"

	"github.com/nats-io/nats.go"

	"action-delay-api-healthchecks/v2/internal/config"
)

// ErrNoResponders means nothing is subscribed to the location's subject: the worker is not
// running, which is a different fault from a worker that is merely slow.
var ErrNoResponders = errors.New("no worker responding on NATS")

// compressionHeader flags a zstd-compressed payload. The workers key off its presence and
// mirror it back on the reply, so the same header governs both directions.
const compressionHeader = "Comp"

// Client issues HTTP probe requests to edge workers.
type Client struct {
	conn        *nats.Conn
	codec       *codec
	compression bool
	log         *slog.Logger
}

// NewClient connects to NATS. It returns successfully even when the server is unreachable -
// the connection retries in the background and IsConnected reports the truth, which is what
// lets the roster break open on a local NATS outage instead of failing to start.
func NewClient(cfg config.NATSConfig, log *slog.Logger) (*Client, error) {
	codec, err := newCodec(zstdDict)
	if err != nil {
		return nil, err
	}

	conn, err := nats.Connect(cfg.URL,
		nats.Name("action-delay-api-healthchecks"),
		nats.MaxReconnects(-1),
		nats.ReconnectWait(5*time.Second),
		nats.RetryOnFailedConnect(true),
		nats.DisconnectErrHandler(func(_ *nats.Conn, err error) {
			log.Warn("NATS disconnected", "err", err)
		}),
		nats.ReconnectHandler(func(c *nats.Conn) {
			log.Info("NATS reconnected", "url", withoutLogin(c.ConnectedUrl()))
		}),
	)
	if err != nil {
		codec.close()
		var urlErr *url.Error
		if errors.As(err, &urlErr) { // it repeats the address
			err = errors.New("nats.url is not a valid address")
		}
		return nil, fmt.Errorf("connect to NATS: %w", err)
	}

	log.Info("NATS client started", "url", withoutLogin(cfg.URL), "compression", cfg.Compression, "dictBytes", len(zstdDict))
	return &Client{conn: conn, codec: codec, compression: cfg.Compression, log: log}, nil
}

// withoutLogin is a NATS address, or a list of them, without the user, password or token in front
// of the host. URL.Redacted would leave a token in, because it stands where the user does.
func withoutLogin(addresses string) string {
	list := strings.Split(addresses, ",")
	for i, address := range list {
		list[i] = address[strings.LastIndex(address, "@")+1:]
	}
	return strings.Join(list, ",")
}

// IsConnected is the cheapest early signal that a fleet-wide failure is local to this host.
func (c *Client) IsConnected() bool {
	return c.conn.IsConnected()
}

// What a worker says about itself, on WORKER.<location>.
const (
	WorkerLeaving = "leaving" // it goes offline soon
	WorkerStarted = "started" // it has just started
)

// WorkerState is one such message. Location is the name in the location's NATS subjects.
type WorkerState struct{ Location, State string }

// OnWorkerState calls handle for each message a worker sends about itself. NATS calls it one at a
// time, so it must not block.
func (c *Client) OnWorkerState(handle func(WorkerState)) error {
	_, err := c.conn.Subscribe("WORKER.*", func(message *nats.Msg) {
		if state := string(message.Data); state == WorkerLeaving || state == WorkerStarted {
			handle(WorkerState{Location: strings.TrimPrefix(message.Subject, "WORKER."), State: state})
		}
	})
	return err
}

// Close drains and shuts down the connection.
func (c *Client) Close() {
	if err := c.conn.Drain(); err != nil {
		c.log.Warn("NATS drain failed, closing", "err", err)
		c.conn.Close()
	}
	c.codec.close()
}

// HTTP asks a location's worker to perform an HTTP request and returns its reply.
//
// The request is taken by value: it is mutated during canonicalization, and callers fan the
// same shape out across many locations and families concurrently.
func (c *Client) HTTP(ctx context.Context, request HTTPRequest, location config.Location) (*HTTPResponse, error) {
	request.omitDefaults()

	subject := "HTTP-" + location.SubjectName()
	compress := c.compression || (location.Compression != nil && *location.Compression)

	var response HTTPResponse
	if err := c.request(ctx, subject, &request, &response, compress); err != nil {
		return nil, err
	}
	return &response, nil
}

func (c *Client) request(ctx context.Context, subject string, request, response any, compress bool) error {
	payload, err := json.Marshal(request)
	if err != nil {
		return fmt.Errorf("marshal request for %s: %w", subject, err)
	}

	message := nats.NewMsg(subject)
	if compress {
		payload = c.codec.encode(payload)
		if len(payload) == 0 {
			return fmt.Errorf("compressing request for %s produced no data", subject)
		}
		message.Header.Set(compressionHeader, "1")
	}
	message.Data = payload

	reply, err := c.conn.RequestMsgWithContext(ctx, message)
	if err != nil {
		if errors.Is(err, nats.ErrNoResponders) {
			return fmt.Errorf("%w on %s", ErrNoResponders, subject)
		}
		return fmt.Errorf("NATS request to %s failed: %w", subject, err)
	}

	data := reply.Data
	// Trust the reply's own header rather than assuming the workers mirror our compression.
	if reply.Header.Get(compressionHeader) != "" {
		data, err = c.codec.decode(reply.Data)
		if err != nil {
			return fmt.Errorf("decompress reply from %s: %w", subject, err)
		}
	}

	if err := json.Unmarshal(data, response); err != nil {
		return fmt.Errorf("unmarshal reply from %s: %w", subject, err)
	}
	return nil
}
