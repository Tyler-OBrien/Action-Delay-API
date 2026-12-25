package pagesbanned

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// fakeAPI plays Cloudflare. gets is consumed one answer per read; the last answer repeats.
type fakeAPI struct {
	mu        sync.Mutex
	createErr error
	gets      []getAnswer
	deleteErr error

	created   []string
	getCalls  int
	deleted   []string
	deleteCtx error // ctx.Err() seen by Delete
	onGet     func()
}

type getAnswer struct {
	errs []string
	err  error
}

func (f *fakeAPI) Create(_ context.Context, hostname string) (*CustomHostname, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.createErr != nil {
		return nil, f.createErr
	}
	f.created = append(f.created, hostname)
	return &CustomHostname{ID: "id-1", Hostname: hostname}, nil
}

func (f *fakeAPI) Get(ctx context.Context, _ string) (*CustomHostname, error) {
	f.mu.Lock()
	index := min(f.getCalls, len(f.gets)-1)
	f.getCalls++
	onGet := f.onGet
	f.mu.Unlock()
	if onGet != nil {
		onGet()
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	answer := f.gets[index]
	if answer.err != nil {
		return nil, answer.err
	}
	return &CustomHostname{ID: "id-1", VerificationErrors: answer.errs}, nil
}

func (f *fakeAPI) Delete(ctx context.Context, id string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.deleted = append(f.deleted, id)
	f.deleteCtx = ctx.Err()
	return f.deleteErr
}

func newTestServer(t *testing.T, api *fakeAPI) (*Server, *bytes.Buffer) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "Bans.txt")
	require.NoError(t, os.WriteFile(path, []byte("softbanned.example\r\nSoftBanned.org\r\n"), 0o600))
	bans, err := LoadBans(path)
	require.NoError(t, err)
	logs := &bytes.Buffer{}
	server := NewServer(slog.New(slog.NewTextHandler(logs, nil)), bans, api)
	server.PollDelay = time.Millisecond
	server.FailedPollDelay = time.Millisecond
	return server, logs
}

func post(server *Server, body string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(http.MethodPost, "/v1/CustomHostnames", strings.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)
	return recorder
}

func bodyOf(recorder *httptest.ResponseRecorder) string {
	raw, _ := io.ReadAll(recorder.Body)
	return string(raw) // byte for byte: no trailing newline, as from ASP.NET
}

// Every case here was sent to the live .NET service on 2026-12-12 and the answers are its own.
// None of them reaches Cloudflare.
func TestAnswersWithoutCallingCloudflare(t *testing.T) {
	api := &fakeAPI{}
	server, _ := newTestServer(t, api)
	for body, want := range map[string]string{
		`{"Hostname":"cloudflare.com"}`:                            `{"data":"Please use this tool on your own domains."}`,
		`{"hostname":"https://Dash.CloudFlare.com:8443/path?x=1"}`: `{"data":"Please use this tool on your own domains."}`,
		`{"Hostname":"foo.pages.dev"}`:                             `{"data":"Please use this tool on your own domains (Not on Cloudflare PSL TLDs, ex not on the pages.dev, but on the Custom Domain you added)."}`,
		`{"Hostname":"pages.dev"}`:                                 `{"data":"Not a valid hostname, is it a fully qualified domain of a valid TLD (Per Public Suffix List)? For example: cookies.cloudflare.com"}`,
		`{"Hostname":"www.softbanned.example"}`:                    `{"data":"Not a valid hostname, is it a fully qualified domain of a valid TLD (Per Public Suffix List)? For example: cookies.cloudflare.com"}`,
		`{"Hostname":"www.softbanned.org"}`:                        `{"data":"Domain cannot be checked by this tool."}`,
		`{"Hostname":""}`:                                          `{"data":"Hostname must not be empty"}`,
		`{"Hostname":"   "}`:                                       `{"data":"Hostname must not be empty"}`,
		`{"Hostname":"foo.notarealtld"}`:                           `{"data":"Not a valid hostname, is it a fully qualified domain of a valid TLD (Per Public Suffix List)? For example: cookies.cloudflare.com"}`,
		`{"Hostname":"localhost"}`:                                 `{"data":"Not a valid hostname, is it a fully qualified domain of a valid TLD (Per Public Suffix List)? For example: cookies.cloudflare.com"}`,
		`{"Hostname":"cloudflare.com."}`:                           `{"data":"Please use this tool on your own domains."}`,
		`{"Hostname":"1.2.3.4"}`:                                   `{"data":"Not a valid hostname, is it a fully qualified domain of a valid TLD (Per Public Suffix List)? For example: cookies.cloudflare.com"}`,
	} {
		recorder := post(server, body)
		assert.Equal(t, http.StatusOK, recorder.Code, body)
		assert.Equal(t, "application/json; charset=utf-8", recorder.Header().Get("Content-Type"), body)
		assert.Equal(t, want, bodyOf(recorder), body)
	}
	// Unparseable input: same shape, the detail after the colon is Go's wording.
	recorder := post(server, `{"Hostname":"not a domain"}`)
	assert.Equal(t, http.StatusOK, recorder.Code)
	assert.True(t, strings.HasPrefix(bodyOf(recorder), `{"data":"Could Not Parse Input: `), bodyOf(recorder))

	assert.Empty(t, api.created)
	assert.Empty(t, api.deleted)
}

func TestBadRequests(t *testing.T) {
	server, _ := newTestServer(t, &fakeAPI{})
	const missing = `{"error":{"code":400,"Message":"One or more validation errors occurred, Missing: 1 Items, Errors: The Hostname field is required.","type":"resource_missing","details":{"statusCode":400,"value":{"Hostname":["The Hostname field is required."]}}}}`
	for _, body := range []string{`{}`, `{"Hostname":null}`} {
		recorder := post(server, body)
		assert.Equal(t, http.StatusBadRequest, recorder.Code, body)
		assert.Equal(t, missing, bodyOf(recorder), body)
	}
	for _, body := range []string{`{`, ``, `{"Hostname":5}`, `[]`} {
		recorder := post(server, body)
		assert.Equal(t, http.StatusBadRequest, recorder.Code, body)
		assert.Contains(t, bodyOf(recorder), `"type":"resource_missing"`, body)
	}

	form := httptest.NewRequest(http.MethodPost, "/v1/CustomHostnames", strings.NewReader("Hostname=cloudflare.com"))
	form.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, form)
	assert.Equal(t, http.StatusUnsupportedMediaType, recorder.Code)
}

func TestRouting(t *testing.T) {
	server, _ := newTestServer(t, &fakeAPI{})
	do := func(method, path string) *httptest.ResponseRecorder {
		request := httptest.NewRequest(method, path, strings.NewReader(`{"Hostname":"cloudflare.com"}`))
		request.Header.Set("Content-Type", "application/json; charset=utf-8")
		recorder := httptest.NewRecorder()
		server.ServeHTTP(recorder, request)
		return recorder
	}
	for _, path := range []string{"/v1/CustomHostnames", "/v1/CustomHostnames/", "/v1/customhostnames", "/V1/CUSTOMHOSTNAMES"} {
		assert.Equal(t, http.StatusOK, do(http.MethodPost, path).Code, path)
	}
	for _, method := range []string{http.MethodGet, http.MethodOptions, http.MethodDelete} {
		recorder := do(method, "/v1/CustomHostnames")
		assert.Equal(t, http.StatusMethodNotAllowed, recorder.Code)
		assert.Equal(t, "POST", recorder.Header().Get("Allow"))
		assert.Equal(t, `{"error":{"code":405,"Message":"Method not allowed: (`+method+`: /v1/CustomHostnames)","type":"method_not_allowed"}}`, bodyOf(recorder))
	}
	for _, path := range []string{"/", "/nope", "/swagger/index.html", "/metrics"} {
		recorder := do(http.MethodGet, path)
		assert.Equal(t, http.StatusNotFound, recorder.Code)
		assert.Equal(t, `{"error":{"code":404,"Message":"Path not found: (GET: `+path+`)","type":"path_not_found"}}`, bodyOf(recorder))
	}
}

func TestHostnameCloudflareAccepts(t *testing.T) {
	// Nothing at first, then only the error every hostname gets in a zone with no fallback origin.
	api := &fakeAPI{gets: []getAnswer{{}, {}, {errs: []string{"Zone does not have a fallback origin set."}}}}
	server, logs := newTestServer(t, api)
	recorder := post(server, `{"Hostname":"https://WWW.Example.com/page"}`)
	assert.Equal(t, http.StatusOK, recorder.Code)
	assert.Equal(t, `{"data":"`+MsgNotBlocked+`"}`, bodyOf(recorder))
	assert.Equal(t, []string{"www.example.com"}, api.created)
	assert.Equal(t, 3, api.getCalls)
	assert.Equal(t, []string{"id-1"}, api.deleted)
	assert.NoError(t, api.deleteCtx)
	assert.Contains(t, logs.String(), "Parsed TLD: com, domain: example.com, subdomain: www")
	assert.Contains(t, logs.String(), "Tested: www.example.com. OK.")
}

func TestHostnameCloudflareRefuses(t *testing.T) {
	api := &fakeAPI{gets: []getAnswer{{errs: []string{
		"custom hostname does not CNAME to this zone.",
		"zone does not have a fallback origin set.",
		"hostname is associated with a held zone, please contact the owner to have the hold removed.",
	}}}}
	server, logs := newTestServer(t, api)
	recorder := post(server, `{"Hostname":"shop.example.com"}`)
	assert.Equal(t, `{"data":"custom hostname does not CNAME to this zone. | hostname is associated with a held zone, please contact the owner to have the hold removed."}`, bodyOf(recorder))
	assert.Equal(t, []string{"id-1"}, api.deleted)
	assert.Contains(t, logs.String(), "Tested: shop.example.com. Got back: custom hostname does not CNAME")
}

func TestCreateRefused(t *testing.T) {
	api := &fakeAPI{createErr: errors.New("Error with Creating Custom Hostname for shop.example.com: 1414 - banned")}
	server, _ := newTestServer(t, api)
	recorder := post(server, `{"Hostname":"shop.example.com"}`)
	// HTTP 200 with an error body whose code is 500: what the .NET controller returned.
	assert.Equal(t, http.StatusOK, recorder.Code)
	assert.Equal(t, `{"error":{"code":500,"Message":"Server Error: Error with Creating Custom Hostname for shop.example.com: 1414 - banned","type":"Internal_Error"}}`, bodyOf(recorder))
	assert.Zero(t, api.getCalls)
	assert.Empty(t, api.deleted, "nothing was created, so nothing to delete")
}

func TestTimesOutAfterSixtyReads(t *testing.T) {
	api := &fakeAPI{gets: []getAnswer{{}}}
	server, logs := newTestServer(t, api)
	recorder := post(server, `{"Hostname":"shop.example.com"}`)
	assert.Equal(t, `{"data":"`+MsgTimedOut+`"}`, bodyOf(recorder))
	assert.Equal(t, 60, api.getCalls)
	assert.Equal(t, []string{"id-1"}, api.deleted)
	assert.Contains(t, logs.String(), "Tested: shop.example.com, timed out.")
}

func TestFailedReadsUseUpTheBudgetFaster(t *testing.T) {
	// A failed read counts as 11, so six of them end the check.
	api := &fakeAPI{gets: []getAnswer{{err: errors.New("boom")}}}
	server, _ := newTestServer(t, api)
	recorder := post(server, `{"Hostname":"shop.example.com"}`)
	assert.Equal(t, `{"data":"`+MsgTimedOut+`"}`, bodyOf(recorder))
	assert.Equal(t, 6, api.getCalls)
	assert.Equal(t, []string{"id-1"}, api.deleted)

	// One failed read, then an answer.
	api = &fakeAPI{gets: []getAnswer{{err: errors.New("boom")}, {errs: []string{noFallbackOrigin}}}}
	server, _ = newTestServer(t, api)
	assert.Equal(t, `{"data":"`+MsgNotBlocked+`"}`, bodyOf(post(server, `{"Hostname":"shop.example.com"}`)))
}

func TestTestHostnameIsDeletedWhenTheCallerLeaves(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	api := &fakeAPI{gets: []getAnswer{{}}}
	api.onGet = func() {
		api.mu.Lock()
		calls := api.getCalls
		api.mu.Unlock()
		if calls == 3 {
			cancel() // nginx gave up, or the browser tab was closed
		}
	}
	server, _ := newTestServer(t, api)
	request := httptest.NewRequest(http.MethodPost, "/v1/CustomHostnames", strings.NewReader(`{"Hostname":"shop.example.com"}`)).WithContext(ctx)
	request.Header.Set("Content-Type", "application/json")
	server.ServeHTTP(httptest.NewRecorder(), request)

	assert.Equal(t, 3, api.getCalls)
	assert.Equal(t, []string{"id-1"}, api.deleted)
	assert.NoError(t, api.deleteCtx, "the delete must not inherit the cancelled request")
}

func TestFailedDeleteIsLoggedAsWarning(t *testing.T) {
	api := &fakeAPI{gets: []getAnswer{{errs: []string{noFallbackOrigin}}}, deleteErr: errors.New("nope")}
	server, logs := newTestServer(t, api)
	assert.Equal(t, http.StatusOK, post(server, `{"Hostname":"shop.example.com"}`).Code)
	assert.Contains(t, logs.String(), "level=WARN")
	assert.Contains(t, logs.String(), "still in the zone")
}

func TestListenAddr(t *testing.T) {
	for input, want := range map[string]string{
		"http://127.0.0.1:7583":  "127.0.0.1:7583",
		"http://127.0.0.1:7583/": "127.0.0.1:7583",
		"http://localhost:5000":  "localhost:5000",
		"http://*:8080":          ":8080",
	} {
		got, err := ListenAddr(input)
		require.NoError(t, err, input)
		assert.Equal(t, want, got)
	}
	for _, input := range []string{"", "https://127.0.0.1:7583", "http://127.0.0.1"} {
		_, err := ListenAddr(input)
		assert.Error(t, err, input)
	}
}
