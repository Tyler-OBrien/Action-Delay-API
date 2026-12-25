// Package slack posts messages to a Slack incoming webhook.
package slack

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// Webhook is a Slack incoming webhook.
type Webhook struct {
	URL    string
	Client *http.Client
}

// New returns a Webhook with a 15 second limit on a post.
func New(webhookURL string) *Webhook {
	return &Webhook{URL: webhookURL, Client: &http.Client{Timeout: 15 * time.Second}}
}

// Post sends text. The webhook URL is a secret, so errors never include it.
func (w *Webhook) Post(ctx context.Context, text string) error {
	body, err := json.Marshal(map[string]string{"text": text})
	if err != nil {
		return err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, w.URL, bytes.NewReader(body))
	if err != nil {
		return errors.New("slack webhook: the URL is not valid")
	}
	request.Header.Set("Content-Type", "application/json; charset=utf-8")
	response, err := w.Client.Do(request)
	if err != nil {
		var urlErr *url.Error
		if errors.As(err, &urlErr) {
			err = urlErr.Err
		}
		return fmt.Errorf("slack webhook: %w", err)
	}
	defer response.Body.Close()
	answer, _ := io.ReadAll(io.LimitReader(response.Body, 1024))
	if response.StatusCode < 200 || response.StatusCode > 299 {
		return fmt.Errorf("slack webhook: HTTP %d: %s", response.StatusCode, strings.TrimSpace(string(answer)))
	}
	return nil
}
