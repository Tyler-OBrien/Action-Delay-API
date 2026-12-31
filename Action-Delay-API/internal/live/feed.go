package live

import (
	"context"
	_ "embed"
	"encoding/json"
	"log/slog"
	"net/url"
	"time"

	"github.com/klauspost/compress/zstd"
	"github.com/nats-io/nats.go"
)

// JobUpdate is the state of a job's current run.
type JobUpdate struct {
	JobName   string     `json:"jobName"`
	Status    *string    `json:"status"`
	RunLength *uint64    `json:"runLength"`
	RunTime   *time.Time `json:"runTime"`
}

// LocationUpdate is the state of a job's current run at one location.
type LocationUpdate struct {
	JobName      string     `json:"jobName"`
	LocationName string     `json:"locationName"`
	Status       *string    `json:"status"`
	RunLength    *uint64    `json:"runLength"`
	RunTime      *time.Time `json:"runTime"`
}

// Core compresses its messages with this dictionary.
//
//go:embed customdict.zstd
var dictionary []byte

var decoder = func() *zstd.Decoder {
	decoder, err := zstd.NewReader(nil, zstd.WithDecoderDicts(dictionary), zstd.WithDecoderMaxMemory(1<<20))
	if err != nil {
		panic(err) // the dictionary is part of the program
	}
	return decoder
}()

// Feed passes the job updates of these NATS servers on to the visitors, until ctx ends. A server
// that can't be reached, now or later, is tried again every few seconds.
func (h *Hub) Feed(ctx context.Context, servers []string) error {
	for _, server := range servers {
		host := server
		if parsed, err := url.Parse(server); err == nil {
			host = parsed.Host // an address can hold a password
		}
		connection, err := nats.Connect(server,
			nats.Name("action-delay-api"),
			nats.RetryOnFailedConnect(true),
			nats.MaxReconnects(-1),
			nats.ReconnectWait(5*time.Second),
			nats.DisconnectErrHandler(func(_ *nats.Conn, err error) {
				if ctx.Err() == nil {
					slog.Warn("Lost the connection to NATS", "server", host, "error", err)
				}
			}),
			nats.ConnectHandler(func(*nats.Conn) { slog.Info("Connected to NATS", "server", host) }),
			nats.ReconnectHandler(func(*nats.Conn) { slog.Info("Connected to NATS again", "server", host) }),
		)
		if err != nil {
			return err
		}
		defer connection.Close()
		if _, err := connection.Subscribe("jobs.>", h.relay); err != nil {
			return err
		}
	}
	<-ctx.Done()
	return nil
}

func (h *Hub) relay(m *nats.Msg) {
	data := m.Data
	if m.Header.Get("Comp") != "" {
		plain, err := decoder.DecodeAll(data, nil)
		if err != nil {
			slog.Error("Could not read a job update", "subject", m.Subject, "error", err)
			return
		}
		data = plain
	}
	var update LocationUpdate
	if err := json.Unmarshal(data, &update); err != nil {
		slog.Error("Could not read a job update", "subject", m.Subject, "error", err)
		return
	}
	// The message says what it is about, not the subject: some job names have dots.
	if update.LocationName != "" {
		h.Publish(JobTopic(update.JobName), "location", update)
		return
	}
	job := JobUpdate{JobName: update.JobName, Status: update.Status, RunLength: update.RunLength, RunTime: update.RunTime}
	h.Publish(JobTopic(job.JobName), "job", job)
	if known, ok := h.names.Job(job.JobName); ok {
		h.Publish(TypeTopic(known.Type), "job", job)
	}
}
