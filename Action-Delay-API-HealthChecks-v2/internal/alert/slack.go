package alert

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"time"
)

// errPermanent marks a failure that retrying cannot fix.
var errPermanent = errors.New("permanent failure")

// One attempt with a short timeout, retried a couple of times. The old 6 x 30s could block the
// probe loop for three minutes - during exactly the incident the alert is about. Giving up early
// is cheap now that the caller holds undelivered batches for the next cycle.
const (
	slackAttempts = 3
	slackTimeout  = 5 * time.Second
)

// Slack posts messages to an incoming webhook.
type Slack struct {
	client *http.Client
}

// NewSlack builds a webhook client.
func NewSlack() *Slack {
	return &Slack{client: &http.Client{Timeout: slackTimeout}}
}

// NewSlackWithClient lets tests supply their own transport.
func NewSlackWithClient(client *http.Client) *Slack {
	return &Slack{client: client}
}

// Post sends one message, retrying transient failures. The webhook address is itself the secret,
// so errors never include it.
func (s *Slack) Post(ctx context.Context, webhookURL, message, username string) error {
	payload, err := json.Marshal(struct {
		Text     string `json:"text"`
		Username string `json:"username"`
	}{Text: message, Username: username})
	if err != nil {
		return fmt.Errorf("marshal slack payload: %w", err)
	}

	var lastErr error
	for attempt := 1; attempt <= slackAttempts; attempt++ {
		if attempt > 1 {
			delay := time.Duration(attempt*50) * time.Millisecond
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(delay):
			}
		}

		lastErr = s.post(ctx, webhookURL, payload)
		if lastErr == nil {
			return nil
		}
		if ctx.Err() != nil {
			return lastErr
		}
		// A revoked webhook or a malformed payload will fail identically every time; burning
		// the budget on it only delays the cycle.
		if errors.Is(lastErr, errPermanent) {
			return lastErr
		}
	}
	return fmt.Errorf("slack webhook failed after %d attempts: %w", slackAttempts, lastErr)
}

func (s *Slack) post(ctx context.Context, webhookURL string, payload []byte) error {
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, webhookURL, bytes.NewReader(payload))
	if err != nil {
		return errors.New("the slack webhook address is not valid")
	}
	request.Header.Set("Content-Type", "application/json")

	response, err := s.client.Do(request)
	if err != nil {
		var urlErr *url.Error
		if errors.As(err, &urlErr) {
			err = urlErr.Err
		}
		return err
	}
	defer response.Body.Close()

	if response.StatusCode < 200 || response.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(response.Body, 512))
		err := fmt.Errorf("slack webhook returned %d: %s", response.StatusCode, bytes.TrimSpace(body))
		// 4xx other than 429 is our fault and will not fix itself.
		if response.StatusCode >= 400 && response.StatusCode < 500 && response.StatusCode != http.StatusTooManyRequests {
			return fmt.Errorf("%w: %w", errPermanent, err)
		}
		return err
	}
	_, _ = io.Copy(io.Discard, response.Body)
	return nil
}
