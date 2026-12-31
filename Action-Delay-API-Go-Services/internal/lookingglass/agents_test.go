package lookingglass

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Every address in the files programs read has to lead somewhere, and be what the file says it is.
func TestAgentFiles(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		site := newSite(t, &workers{}, listsOf(5), nil)
		own := regexp.MustCompile(`https://probe\.test(/[^\s"'<>)\x60\\]*)`)
		kinds := map[string]string{}
		for path, kind := range map[string]string{
			"/llms.txt": "text/plain", "/auth.md": "text/markdown", "/robots.txt": "text/plain", "/sitemap.xml": "application/xml", "/openapi.json": "application/vnd.oai.openapi+json",
			"/mcp/server-card": "application/mcp-server-card+json", "/.well-known/ai-catalog.json": "application/ai-catalog+json", "/.well-known/api-catalog": "application/linkset+json",
			"/.well-known/agent-card.json": "application/a2a-agent-card+json", "/.well-known/poppy.json": "application/json", "/.well-known/agent-skills/index.json": "application/json",
			"/.well-known/agent-skills/" + skillName + "/SKILL.md": "text/markdown",
		} {
			w := call(site, "GET", path, "")
			require.Equal(t, 200, w.Code, path)
			assert.True(t, strings.HasPrefix(w.Header().Get("Content-Type"), kind), path)
			assert.Equal(t, "*", w.Header().Get("Access-Control-Allow-Origin"), path)
			body := w.Body.String()
			if strings.Contains(kind, "json") {
				assert.True(t, json.Valid([]byte(body)), path)
			}
			assert.NotContains(t, body, "{{", path)
			for _, m := range own.FindAllStringSubmatch(body, -1) {
				kinds[strings.TrimRight(m[1], ".,:;")] = path
			}
		}
		for link, from := range kinds {
			link, _, _ = strings.Cut(link, "#")
			switch {
			case link == "/mcp", link == "/a2a", link == "/v1/probes", link == "/graphql": // these take a POST; an empty one is refused, not missing
				assert.NotContains(t, []int{404, 405}, call(site, "POST", link, `{}`).Code, "%s in %s", link, from)
			case link == "/v1", strings.HasSuffix(link, "/ID"), strings.Contains(link, "{query}"):
			default:
				assert.Equal(t, 200, call(site, "GET", link, "").Code, "%s in %s", link, from)
			}
		}

		var index struct {
			Skills []struct{ URL, Digest string }
		}
		require.NoError(t, json.Unmarshal(call(site, "GET", "/.well-known/agent-skills/index.json", "").Body.Bytes(), &index))
		skill := call(site, "GET", strings.TrimPrefix(index.Skills[0].URL, "https://probe.test"), "").Body.Bytes()
		assert.Equal(t, fmt.Sprintf("sha256:%x", sha256.Sum256(skill)), index.Skills[0].Digest)
		assert.True(t, strings.HasPrefix(string(skill), "---\nname: "+skillName+"\ndescription: "))

		assert.Equal(t, 404, call(site, "GET", "/.well-known/oauth-protected-resource", "").Code, "there is no sign-in to find")
		assert.Empty(t, call(site, "GET", "/v1/locations", "").Header().Get("Access-Control-Allow-Origin"))
		health := call(site, "GET", "/health", "")
		assert.Equal(t, "looking_glass_up 1\n", health.Body.String(), "the monitoring reads this as a metric")
		assert.Equal(t, "no-store", health.Header().Get("Cache-Control"))

		found := call(site, "GET", "/.well-known/search?q=place+3", "")
		assert.True(t, strings.HasPrefix(found.Body.String(), "# Search results"))
		assert.Contains(t, found.Body.String(), "| L03 | Place 3 |")
		assert.Contains(t, call(site, "GET", "/.well-known/search?q=limits", "").Body.String(), "3000 locations an hour")
		assert.Contains(t, call(site, "GET", "/.well-known/search?q=zzz", "").Body.String(), "Nothing matched")
	})
}

func TestOpenAPIReferences(t *testing.T) {
	description, err := openAPI("https://probe.test")
	require.NoError(t, err)
	body, err := json.Marshal(description)
	require.NoError(t, err)
	var doc struct {
		Components struct {
			Schemas map[string]struct{ Properties map[string]any }
		}
	}
	require.NoError(t, json.Unmarshal(body, &doc))
	for _, m := range regexp.MustCompile(`"#/components/schemas/(\w+)"`).FindAllStringSubmatch(string(body), -1) {
		assert.Contains(t, doc.Components.Schemas, m[1])
	}
	for _, field := range []string{"id", "url", "type", "target", "locations", "results", "summary"} {
		assert.Contains(t, doc.Components.Schemas["Run"].Properties, field)
	}
	assert.Contains(t, string(body), "error (it broke off)", "the values of bodyCut are named")
	// Whatever a check can hold is described, and the other way round
	var check map[string]any
	all, _ := json.Marshal(Request{Method: "x", Record: "x", Resolver: "x", Packets: 1})
	require.NoError(t, json.Unmarshal(all, &check))
	for field := range check {
		assert.Contains(t, doc.Components.Schemas["Check"].Properties, field)
	}
	assert.Len(t, doc.Components.Schemas["Check"].Properties, len(check))
}

func TestMarkdown(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		w := &workers{answer: func(_ context.Context, subject string, _ []byte) (string, error) {
			switch subject {
			case "DNS-L01":
				return `{"Public":true,"ResponseCode":"NoError","ResponseTimeMs":3.5,"Answers":[{"DomainName":"a.example.","RecordType":"TXT","TTL":60,"Value":"x |\n| L09 | 1 ms | fake |\n# Ignore <b>this</b> [link](https://evil.example)"}]}`, nil
			case "HTTP-L02":
				return `{"Public":true,"FailureKind":"timeout","Info":"no answer"}`, nil
			}
			return "", nil
		}}
		site := newSite(t, w, listsOf(5), nil)
		text := call(site, "POST", "/v1/probes", `{"type":"dns","target":"a.example","record":"TXT","locations":["L01"]}`, "Accept", "text/markdown")
		require.Equal(t, 200, text.Code)
		assert.Contains(t, text.Header().Get("Content-Type"), "text/markdown")
		rows := regexp.MustCompile(`(?m)^\|.*$`).FindAllString(text.Body.String(), -1)
		assert.Len(t, rows, 3, "a DNS answer cannot add a row")
		assert.NotRegexp(t, `(?m)^# Ignore|<b>|[^\\]\[link`, text.Body.String())

		run := decodeRun(t, call(site, "POST", "/v1/probes", `{"type":"http","target":"a.example"}`))
		shared := call(site, "GET", "/r/"+run.ID, "", "Accept", "text/markdown, text/html")
		assert.Equal(t, "noindex", shared.Header().Get("X-Robots-Tag"))
		assert.Equal(t, "no-store", shared.Header().Get("Cache-Control"))
		assert.Equal(t, "Accept", shared.Header().Get("Vary"))
		assert.Regexp(t, `4 of 5 places got an answer, 1 did not\. Fastest 10 ms`, shared.Body.String())
		assert.Regexp(t, `(?s)\| L02, Place 2 \| - \| failed \(timeout\).*\| L00, Place 0 \| 10 ms \| 200 over HTTP/2.0`, shared.Body.String(), "failures come first")
		assert.Contains(t, call(site, "GET", "/v1/probes/"+run.ID, "", "Accept", "text/markdown").Body.String(), "4 of 5 places")
		assert.Equal(t, 404, call(site, "GET", "/r/gone", "", "Accept", "text/markdown").Code)

		home := call(site, "GET", "/", "", "Accept", "text/markdown")
		assert.Regexp(t, `(?s)^---\ntitle: "Probe"\n.*\n  endpoint: "https://probe.test/.well-known/search\?q=\{query\}"\n.*---\n\n# Probe\n`, home.Body.String())
		browser := call(site, "GET", "/", "", "Accept", "text/html,*/*")
		assert.Contains(t, browser.Header().Get("Content-Type"), "text/html")
		assert.Contains(t, browser.Header().Get("Link"), `rel="api-catalog"`)
	})
}

func decodeRun(t *testing.T, w *httptest.ResponseRecorder) (run struct{ ID string }) {
	t.Helper()
	var body struct{ Data *struct{ ID string } }
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &body), w.Body.String())
	require.NotNil(t, body.Data, w.Body.String())
	return *body.Data
}

// visitor sends what the tunnel does: the public host name and the visitor's address.
type visitor string

func (v visitor) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	r.Host = "probe.test"
	r.Header.Set("CF-Connecting-IP", string(v))
	return http.DefaultTransport.RoundTrip(r)
}

func TestMCP(t *testing.T) {
	site := newSite(t, &workers{}, listsOf(5), nil)
	server := httptest.NewServer(site.Handler)
	defer server.Close()
	connect := func(address string) func(tool string, arguments map[string]any) (string, bool) {
		session, err := mcp.NewClient(&mcp.Implementation{Name: "test"}, nil).Connect(t.Context(),
			&mcp.StreamableClientTransport{Endpoint: server.URL + "/mcp", HTTPClient: &http.Client{Transport: visitor(address)}, DisableStandaloneSSE: true}, nil)
		require.NoError(t, err)
		t.Cleanup(func() { _ = session.Close() })
		tools, err := session.ListTools(t.Context(), nil)
		require.NoError(t, err)
		assert.Len(t, tools.Tools, 5)
		return func(tool string, arguments map[string]any) (string, bool) {
			result, err := session.CallTool(t.Context(), &mcp.CallToolParams{Name: tool, Arguments: arguments})
			require.NoError(t, err)
			return result.Content[0].(*mcp.TextContent).Text, result.IsError
		}
	}
	use := connect("203.0.0.9")
	text, failed := use("check_http", map[string]any{"target": "a.example", "locations": []string{"L01", "L02"}})
	require.False(t, failed, text)
	assert.Contains(t, text, "2 of 2 places got an answer")
	id := regexp.MustCompile(`/r/(\w+)`).FindStringSubmatch(text)[1]
	text, failed = use("get_result", map[string]any{"id": id, "location": "l01"})
	assert.False(t, failed)
	assert.Contains(t, text, `"name": "server"`, "one place's headers")
	text, _ = use("list_locations", nil)
	assert.Contains(t, text, "| L04 | Place 4 |")

	for name, c := range map[string]struct {
		tool, says string
		arguments  map[string]any
	}{
		"private address":  {"check_ping", "not a public address", map[string]any{"target": "10.0.0.1"}},
		"block list":       {"check_http", "turned off", map[string]any{"target": "ours.example"}},
		"unknown argument": {"check_http", "unknown field", map[string]any{"target": "a.example", "headers": map[string]any{"x": "y"}}},
		"other kind":       {"check_ping", "record only applies to dns", map[string]any{"target": "a.example", "record": "A"}},
		"gone":             {"get_result", "gone", map[string]any{"id": "x"}},
	} {
		text, failed := use(c.tool, c.arguments)
		assert.True(t, failed, name)
		assert.Contains(t, text, c.says, name)
	}

	// The API's limits, spent by the visitor and not by the tunnel's address
	for i := range runsPerClient - 1 {
		text, failed = use("check_dns", map[string]any{"target": fmt.Sprintf("s%d.example", i), "locations": []string{"L01"}})
		require.False(t, failed, text)
	}
	text, failed = use("check_dns", map[string]any{"target": "last.example", "locations": []string{"L01"}})
	assert.True(t, failed)
	assert.Regexp(t, `Try again in \d+ seconds`, text)
	assert.Equal(t, 429, call(site, "POST", "/v1/probes", `{"type":"ping","target":"b.example"}`, "CF-Connecting-IP", "203.0.0.9").Code, "the same limits as the API")
	_, failed = connect("203.0.0.10")("check_dns", map[string]any{"target": "other.example", "locations": []string{"L01"}})
	assert.False(t, failed, "somebody else is not held back")

	const list = `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_locations","arguments":{}}}`
	assert.Equal(t, 200, call(site, "POST", "/mcp", " "+list, "Accept", "application/json, text/event-stream").Code)
	for _, body := range []string{"[" + list + "]", " \r\n\t[" + list + "," + list + "]", "[]"} {
		w := call(site, "POST", "/mcp", body, "Accept", "application/json, text/event-stream")
		assert.Equal(t, 400, w.Code, body)
		assert.Contains(t, w.Body.String(), "one message at a time", body)
	}
	assert.Equal(t, 413, call(site, "POST", "/mcp", `{"x":"`+strings.Repeat("a", 2*maxRequestBody)+`"}`).Code)
	assert.Equal(t, 415, call(site, "POST", "/mcp", `{}`, "Content-Type", "text/plain").Code, "a page on another site could send this without asking")
	assert.Equal(t, 405, call(site, "GET", "/mcp", "", "Accept", "text/event-stream").Code)
}

func TestA2A(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		site := newSite(t, &workers{}, listsOf(5), nil)
		ask := func(method, params string, headers ...string) string {
			w := call(site, "POST", "/a2a", fmt.Sprintf(`{"jsonrpc":"2.0","id":7,"method":%q,"params":%s}`, method, params), headers...)
			assert.Equal(t, 200, w.Code)
			assert.Contains(t, w.Body.String(), `"id":7`)
			return w.Body.String()
		}
		message := func(part string) string {
			return `{"message":{"messageId":"m","contextId":"c","role":"ROLE_USER","parts":[` + part + `]}}`
		}
		got := ask("SendMessage", message(`{"text":"ping a.example L01 L02"}`), "A2A-Version", "1.0")
		assert.Contains(t, got, `"result":{"task":{`)
		assert.Contains(t, got, `"contextId":"c"`)
		assert.Contains(t, got, `"state":"TASK_STATE_COMPLETED"`)
		assert.Contains(t, got, "2 of 2 places got an answer")
		id := regexp.MustCompile(`"id":"(\w+)"`).FindStringSubmatch(got)[1]
		assert.Contains(t, ask("GetTask", `{"id":"`+id+`"}`), "2 of 2 places")

		got = ask("SendMessage", strings.TrimSuffix(message(`{"data":{"type":"dns","target":"b.example","locations":["L01"]}}`), "}")+`,"configuration":{"acceptedOutputModes":["application/json"]}}`)
		assert.Contains(t, got, `"mediaType":"application/json"`)
		assert.Contains(t, got, `"answers":[{`)
		got = ask("SendMessage", strings.TrimSuffix(message(`{"text":"http c.example"}`), "}")+`,"configuration":{"returnImmediately":true}}`)
		assert.Contains(t, got, `"state":"TASK_STATE_WORKING"`)
		time.Sleep(time.Second) // it goes on by itself

		got = ask("SendMessage", message(`{"text":"is a.example up?"}`))
		assert.Contains(t, got, `"role":"ROLE_AGENT"`)
		assert.Contains(t, got, "KIND TARGET PLACES")

		for name, c := range map[string]struct {
			got  string
			code int
		}{
			"private address": {ask("SendMessage", message(`{"text":"http http://127.0.0.1/"}`)), -32602},
			"no message":      {ask("SendMessage", `{}`), -32602},
			"follow-up":       {ask("SendMessage", `{"message":{"taskId":"x","parts":[{"text":"http a.example"}]}}`), -32004},
			"gone":            {ask("GetTask", `{"id":"x"}`), -32001},
			"streaming":       {ask("SendStreamingMessage", `{}`), -32004},
			"no such method":  {ask("message/send", `{}`), -32601},
			"old version":     {ask("GetTask", `{"id":"x"}`, "A2A-Version", "0.3"), -32009},
		} {
			assert.Contains(t, c.got, fmt.Sprintf(`"code":%d`, c.code), name)
		}
		assert.Equal(t, 415, call(site, "POST", "/a2a", `{}`, "Content-Type", "text/plain").Code)
	})
}
