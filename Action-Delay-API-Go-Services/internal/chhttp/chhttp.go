// Package chhttp runs read queries over ClickHouse's HTTP interface, the one the .NET services'
// client used, with the settings from their connection strings.
package chhttp

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"action-delay-services/internal/connstr"
)

// Client queries one ClickHouse database.
type Client struct {
	Settings connstr.ClickHouse
	HTTP     *http.Client
}

// New returns a Client with a 60 second limit on a query.
func New(settings connstr.ClickHouse) *Client {
	return &Client{Settings: settings, HTTP: &http.Client{Timeout: 60 * time.Second}}
}

// StatusError is ClickHouse refusing a request: it answered, with something other than 200.
type StatusError struct {
	Code    int
	Message string
}

func (e *StatusError) Error() string {
	return fmt.Sprintf("clickhouse answered HTTP %d: %s", e.Code, e.Message)
}

// Insert sends rows, one JSON object a line, into table. ClickHouse converts each value to its
// column's type. Dates may be ISO 8601 ("2026-12-12T01:41:05.8911139Z"), a column missing from a
// row gets its default, and a key that is not a column is an error.
//
// async_insert is off, because the rows were gathered before they came here. With it, ClickHouse
// holds them for a moment first, and when it is stopped just then it stores them without
// answering, so that they are sent again and stored twice.
//
// token names these rows: a table with non_replicated_deduplication_window ignores a second insert
// with a token it has seen, and so do the tables its materialized views fill. It may be empty.
func (c *Client) Insert(ctx context.Context, table string, rows []byte, token string) error {
	parameters := url.Values{
		"database":                         {c.Settings.Database},
		"query":                            {"INSERT INTO `" + table + "` FORMAT JSONEachRow"},
		"date_time_input_format":           {"best_effort"},
		"input_format_skip_unknown_fields": {"0"},
		"async_insert":                     {"0"},
	}
	if token != "" {
		parameters.Set("insert_deduplication_token", token)
	}
	_, err := c.post(ctx, c.Settings.URL()+"?"+parameters.Encode(), bytes.NewReader(rows))
	return err
}

// Query runs a SELECT and returns its rows, each a slice of column values as ClickHouse prints
// them in TabSeparated form. The query must not carry its own FORMAT clause.
func (c *Client) Query(ctx context.Context, query string) ([][]string, error) {
	raw, err := c.post(ctx, c.Settings.URL()+"?database="+url.QueryEscape(c.Settings.Database), strings.NewReader(query+" FORMAT TabSeparated"))
	if err != nil {
		return nil, err
	}
	var rows [][]string
	for _, line := range strings.Split(strings.TrimRight(string(raw), "\n"), "\n") {
		if line != "" {
			rows = append(rows, strings.Split(line, "\t"))
		}
	}
	return rows, nil
}

func (c *Client) post(ctx context.Context, target string, body io.Reader) ([]byte, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, target, body)
	if err != nil {
		return nil, err
	}
	request.Header.Set("X-ClickHouse-User", c.Settings.User)
	request.Header.Set("X-ClickHouse-Key", c.Settings.Password)
	response, err := c.HTTP.Do(request)
	if err != nil {
		var urlErr *url.Error
		if errors.As(err, &urlErr) {
			err = urlErr.Err
		}
		return nil, fmt.Errorf("clickhouse: %w", err)
	}
	defer response.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(response.Body, 16<<20))
	if err != nil {
		return nil, fmt.Errorf("clickhouse: %w", err)
	}
	if response.StatusCode != http.StatusOK {
		message := strings.TrimSpace(string(raw))
		if len(message) > 400 {
			message = message[:400]
		}
		return nil, &StatusError{Code: response.StatusCode, Message: message}
	}
	return raw, nil
}
