package pagesbanned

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

// DefaultAPIBase is the Cloudflare API.
const DefaultAPIBase = "https://api.cloudflare.com/client/v4"

// Cloudflare is the three custom hostname calls the check needs.
type Cloudflare struct {
	BaseURL string
	ZoneID  string
	Token   string
	Client  *http.Client
	// Retries is how many more times a request is sent after a network error, a 408 or a 5xx.
	// RetryDelay is the wait before the first of them; each later wait is that much longer.
	Retries    int
	RetryDelay time.Duration
}

// NewCloudflare returns a client with the .NET service's settings: six retries, 50 ms apart and
// growing, and a 100 second limit on a request.
func NewCloudflare(zoneID, token string) *Cloudflare {
	return &Cloudflare{
		BaseURL:    DefaultAPIBase,
		ZoneID:     zoneID,
		Token:      token,
		Client:     &http.Client{Timeout: 100 * time.Second},
		Retries:    6,
		RetryDelay: 50 * time.Millisecond,
	}
}

// CustomHostname is the part of Cloudflare's custom hostname object that is used.
type CustomHostname struct {
	ID                 string   `json:"id"`
	Hostname           string   `json:"hostname"`
	Status             string   `json:"status"`
	VerificationErrors []string `json:"verification_errors"`
}

type apiMessage struct {
	Code    int64  `json:"code"`
	Message string `json:"message"`
}

type apiResponse struct {
	Result  *CustomHostname `json:"result"`
	Success bool            `json:"success"`
	Errors  []apiMessage    `json:"errors"`
}

// Create adds the hostname to the zone with no certificate requested.
func (c *Cloudflare) Create(ctx context.Context, hostname string) (*CustomHostname, error) {
	body, err := json.Marshal(map[string]any{"ssl": nil, "hostname": hostname})
	if err != nil {
		return nil, err
	}
	return c.do(ctx, http.MethodPost, "", body, "Creating Custom Hostname for "+hostname)
}

// Get reads a custom hostname back.
func (c *Cloudflare) Get(ctx context.Context, id string) (*CustomHostname, error) {
	return c.do(ctx, http.MethodGet, "/"+id, nil, "Getting Custom Hostname "+id)
}

// Delete removes a custom hostname.
func (c *Cloudflare) Delete(ctx context.Context, id string) error {
	_, err := c.do(ctx, http.MethodDelete, "/"+id, nil, "Deleting Custom Hostname "+id)
	return err
}

// do sends one call and reads Cloudflare's envelope. The error texts are the .NET service's,
// because the create error is shown to the person using the tool.
func (c *Cloudflare) do(ctx context.Context, method, suffix string, body []byte, what string) (*CustomHostname, error) {
	status, raw, err := c.send(ctx, method, c.BaseURL+"/zones/"+c.ZoneID+"/custom_hostnames"+suffix, body)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", what, err)
	}
	if strings.TrimSpace(string(raw)) == "" {
		return nil, fmt.Errorf("Could not get response %s from API, API returned nothing, Status Code: %d", what, status)
	}
	var parsed apiResponse
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil, fmt.Errorf("Could not read response %s from API, Status Code: %d", what, status)
	}
	if len(parsed.Errors) > 0 {
		parts := make([]string, len(parsed.Errors))
		for i, apiErr := range parsed.Errors {
			parts[i] = fmt.Sprintf("%d - %s", apiErr.Code, apiErr.Message)
		}
		return nil, fmt.Errorf("Error with %s: %s", what, strings.Join(parts, " | "))
	}
	if !parsed.Success {
		return nil, errors.New("Response Success did not indicate success")
	}
	if parsed.Result == nil {
		return nil, fmt.Errorf("Could not get response %s from API, no result", what)
	}
	return parsed.Result, nil
}

func (c *Cloudflare) send(ctx context.Context, method, target string, body []byte) (int, []byte, error) {
	for attempt := 0; ; attempt++ {
		if attempt > 0 {
			select {
			case <-ctx.Done():
				return 0, nil, ctx.Err()
			case <-time.After(time.Duration(attempt) * c.RetryDelay):
			}
		}
		status, raw, err := c.sendOnce(ctx, method, target, body)
		transient := err != nil || status == http.StatusRequestTimeout || status >= 500
		if !transient || ctx.Err() != nil || attempt >= c.Retries {
			if err != nil {
				return 0, nil, err
			}
			return status, raw, nil
		}
	}
}

func (c *Cloudflare) sendOnce(ctx context.Context, method, target string, body []byte) (int, []byte, error) {
	var reader io.Reader
	if body != nil {
		reader = bytes.NewReader(body)
	}
	request, err := http.NewRequestWithContext(ctx, method, target, reader)
	if err != nil {
		return 0, nil, err
	}
	request.Header.Set("Authorization", "Bearer "+c.Token)
	if body != nil {
		request.Header.Set("Content-Type", "application/json; charset=utf-8")
	}
	response, err := c.Client.Do(request)
	if err != nil {
		// Without the URL: it holds the zone ID, and the create error is shown to the caller.
		var urlErr *url.Error
		if errors.As(err, &urlErr) {
			err = urlErr.Err
		}
		return 0, nil, err
	}
	defer response.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(response.Body, 4<<20))
	if err != nil {
		return 0, nil, err
	}
	return response.StatusCode, raw, nil
}
