package chsync

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"time"

	"github.com/nats-io/nats.go"
	"github.com/nats-io/nats.go/jetstream"

	"action-delay-services/internal/chhttp"
)

// The settings the live streams and consumers have. They are used only when one does not exist
// yet: an existing stream or consumer is never changed. (The .NET source says 20 seconds for the
// ack wait. In production the AMS consumers have 20 and the SIN ones 30; both stay as they are.)
const (
	consumerAckWait       = 30 * time.Second
	consumerMaxAckPending = 15_000
	streamMaxMessages     = 20_000_000
)

// JetStreamConsumer is a table's durable consumer on NATS. It looks the consumer up on first use
// and again after an error, so a restarted NATS server or a recreated consumer is picked up.
type JetStreamConsumer struct {
	JetStream jetstream.JetStream
	Table     string
	Runner    string
	// ReadOnly makes a missing stream or consumer an error instead of creating it.
	ReadOnly bool
	// Buffer is how many messages may wait here, received and not yet handed out. Default 500.
	Buffer int

	mu       sync.Mutex
	consumer jetstream.Consumer
	// messages is the open pull: the library asks NATS for more as the buffer empties, and
	// renews the request by itself after a reconnect.
	messages jetstream.MessagesContext
}

func (c *JetStreamConsumer) open(ctx context.Context) (jetstream.Consumer, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.consumer != nil {
		return c.consumer, nil
	}
	streamName, name := StreamName(c.Table), ConsumerName(c.Table, c.Runner)
	stream, err := c.JetStream.Stream(ctx, streamName)
	if errors.Is(err, jetstream.ErrStreamNotFound) && !c.ReadOnly {
		stream, err = c.JetStream.CreateStream(ctx, jetstream.StreamConfig{
			Name:        streamName,
			Subjects:    []string{Subject(c.Table)},
			Storage:     jetstream.FileStorage,
			Retention:   jetstream.InterestPolicy,
			Compression: jetstream.S2Compression,
			MaxMsgs:     streamMaxMessages,
		})
	}
	if err != nil {
		return nil, fmt.Errorf("stream %s: %w", streamName, err)
	}
	consumer, err := stream.Consumer(ctx, name)
	if errors.Is(err, jetstream.ErrConsumerNotFound) && !c.ReadOnly {
		consumer, err = stream.CreateConsumer(ctx, jetstream.ConsumerConfig{
			Name:          name,
			Durable:       name,
			AckPolicy:     jetstream.AckExplicitPolicy,
			AckWait:       consumerAckWait,
			MaxAckPending: consumerMaxAckPending,
			DeliverPolicy: jetstream.DeliverAllPolicy,
		})
	}
	if err != nil {
		return nil, fmt.Errorf("consumer %s: %w", name, err)
	}
	c.consumer = consumer
	return consumer, nil
}

// forget drops the consumer and its open pull, so that both are looked up again.
func (c *JetStreamConsumer) forget() {
	c.Reset()
	c.mu.Lock()
	c.consumer = nil
	c.mu.Unlock()
}

// Reset implements Consumer: it closes the open pull and discards what it had buffered.
func (c *JetStreamConsumer) Reset() {
	c.mu.Lock()
	messages := c.messages
	c.messages = nil
	c.mu.Unlock()
	if messages != nil {
		messages.Stop()
	}
}

func (c *JetStreamConsumer) pull(ctx context.Context) (jetstream.MessagesContext, error) {
	consumer, err := c.open(ctx)
	if err != nil {
		return nil, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.messages == nil {
		buffer := c.Buffer
		if buffer <= 0 {
			buffer = jetstream.DefaultMaxMessages
		}
		messages, err := consumer.Messages(jetstream.PullMaxMessages(buffer))
		if err != nil {
			return nil, err
		}
		c.messages = messages
	}
	return c.messages, nil
}

// Next implements Consumer.
func (c *JetStreamConsumer) Next(ctx context.Context, wait time.Duration) (Message, error) {
	if wait <= 0 {
		return nil, nil
	}
	messages, err := c.pull(ctx)
	if err != nil {
		c.forget()
		return nil, err
	}
	waitCtx, cancel := context.WithTimeout(ctx, wait)
	defer cancel()
	message, err := messages.Next(jetstream.NextContext(waitCtx))
	switch {
	case err != nil && waitCtx.Err() != nil, errors.Is(err, nats.ErrTimeout):
		return nil, nil
	case err != nil:
		// The consumer is gone, the pull was closed, or the connection is: start again.
		c.forget()
		return nil, err
	}
	return streamMessage{message}, nil
}

// streamMessage adds the time the stream stored the message.
type streamMessage struct{ jetstream.Msg }

// Published implements Message.
func (m streamMessage) Published() time.Time {
	metadata, err := m.Metadata()
	if err != nil {
		return time.Time{}
	}
	return metadata.Timestamp
}

// ID implements Message.
func (m streamMessage) ID() string { return m.Headers().Get(nats.MsgIdHdr) }

// StreamOnly implements Message.
func (m streamMessage) StreamOnly() bool { return m.Headers().Get(StreamOnlyHeader) != "" }

// StreamOnlyConsumer leaves out the rows whose sender also writes them to this host's ClickHouse
// itself. They are acknowledged, because they are done.
type StreamOnlyConsumer struct{ Consumer }

// Next implements Consumer.
func (c StreamOnlyConsumer) Next(ctx context.Context, wait time.Duration) (Message, error) {
	for deadline := time.Now().Add(wait); ; {
		message, err := c.Consumer.Next(ctx, time.Until(deadline))
		if message == nil || err != nil || message.StreamOnly() {
			return message, err
		}
		if err := message.Ack(); err != nil {
			return nil, err
		}
	}
}

// State implements Consumer.
func (c *JetStreamConsumer) State(ctx context.Context) (ConsumerState, error) {
	info, err := c.Info(ctx)
	if err != nil {
		return ConsumerState{}, err
	}
	return ConsumerState{AckPending: info.NumAckPending, Redelivered: info.NumRedelivered, Pending: info.NumPending}, nil
}

// Info returns the consumer as the server describes it.
func (c *JetStreamConsumer) Info(ctx context.Context) (*jetstream.ConsumerInfo, error) {
	consumer, err := c.open(ctx)
	if err != nil {
		return nil, err
	}
	infoCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	info, err := consumer.Info(infoCtx)
	if err != nil {
		c.forget()
		return nil, err
	}
	return info, nil
}

// ClickHouse is the local ClickHouse over HTTP.
type ClickHouse struct {
	Client *chhttp.Client
}

// ColumnTypes implements Database.
func (c ClickHouse) ColumnTypes(ctx context.Context, table string) (map[string]string, error) {
	if !ValidTable(table) {
		return nil, fmt.Errorf("table name %q is not valid", table)
	}
	rows, err := c.Client.Query(ctx, "SELECT name, type FROM system.columns WHERE database = currentDatabase() AND table = '"+table+"'")
	if err != nil {
		return nil, err
	}
	columns := make(map[string]string, len(rows))
	for _, row := range rows {
		if len(row) != 2 {
			return nil, fmt.Errorf("system.columns: unexpected row %q", row)
		}
		columns[row[0]] = row[1]
	}
	return columns, nil
}

// Insert implements Database.
func (c ClickHouse) Insert(ctx context.Context, table string, rows []byte, token string) error {
	if !ValidTable(table) {
		return fmt.Errorf("table name %q is not valid", table)
	}
	return c.Client.Insert(ctx, table, rows, token)
}
