package lookingglass

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"net/netip"
	"slices"
	"strings"

	"github.com/labstack/echo/v4"

	"action-delay-services/internal/buildinfo"
)

// The Agent2Agent protocol, version 1.0, over JSON-RPC at /a2a. A message asks for a check, the
// task it starts is a run, and GetTask reads it again. There is no model behind it: a message is
// the JSON the API takes, or "ping example.com EU".

const a2aVersion = "1.0"

const a2aHelp = `Send a check as text, "KIND TARGET PLACES": for example "http https://example.com/ spread", "dns example.com" or "ping example.com EU AMS". ` +
	`KIND is http, dns or ping. PLACES are region codes, location codes, "spread" for a few places far apart, or "all", which is the default. ` +
	`For more options send the JSON the API takes, as text or as a data part: {"type": "dns", "target": "example.com", "record": "MX", "locations": ["all"]}.`

func agentCard(site string) any {
	skill := func(id, name, description string, tags, examples []string) any {
		return map[string]any{"id": id, "name": name, "description": description, "tags": tags, "examples": examples}
	}
	return map[string]any{
		"name": "Probe", "description": shortDescription + " " + a2aHelp, "version": buildinfo.Version, "documentationUrl": site + "/llms.txt",
		"supportedInterfaces": []any{map[string]any{"url": site + "/a2a", "protocolBinding": "JSONRPC", "protocolVersion": a2aVersion}},
		"capabilities":        map[string]any{"streaming": false, "pushNotifications": false},
		"defaultInputModes":   []string{"text/plain", "application/json"},
		"defaultOutputModes":  []string{typeMarkdown, "application/json"},
		"skills": []any{
			skill("http", "HTTP check", "Requests a URL from many places and reports the status, address and timings each one got.",
				[]string{"http", "uptime", "latency", "cdn"}, []string{"http https://example.com/ spread", `{"type": "http", "target": "https://example.com/", "method": "HEAD", "locations": ["AS"]}`}),
			skill("dns", "DNS check", "Looks up a record from many places through a public resolver and reports each answer.",
				[]string{"dns", "propagation"}, []string{"dns example.com", `{"type": "dns", "target": "example.com", "record": "MX", "resolver": "8.8.8.8"}`}),
			skill("ping", "Ping check", "Pings a host from many places and reports the round trip and loss.",
				[]string{"ping", "latency", "packet loss"}, []string{"ping example.com EU AMS"}),
		},
	}
}

type (
	rpcRequest struct {
		JSONRPC string          `json:"jsonrpc"`
		ID      json.RawMessage `json:"id"`
		Method  string          `json:"method"`
		Params  json.RawMessage `json:"params"`
	}
	rpcError struct {
		Code    int            `json:"code"`
		Message string         `json:"message"`
		Data    map[string]any `json:"data,omitempty"`
	}
	a2aPart struct {
		Text      string          `json:"text,omitempty"`
		Data      json.RawMessage `json:"data,omitempty"`
		MediaType string          `json:"mediaType,omitempty"`
	}
	a2aSend struct {
		Message *struct {
			MessageID string    `json:"messageId"`
			ContextID string    `json:"contextId"`
			TaskID    string    `json:"taskId"`
			Parts     []a2aPart `json:"parts"`
		} `json:"message"`
		Configuration struct {
			AcceptedOutputModes []string `json:"acceptedOutputModes"`
			ReturnImmediately   bool     `json:"returnImmediately"`
		} `json:"configuration"`
	}
)

func (e *rpcError) Error() string { return e.Message }

func (s *Service) addA2A(e *echo.Echo) {
	e.POST("/a2a", func(c echo.Context) error {
		var req rpcRequest
		answer := func(result any, err error) error {
			reply := map[string]any{"jsonrpc": "2.0", "id": req.ID}
			if len(req.ID) == 0 {
				reply["id"] = nil
			}
			var known *rpcError
			switch {
			case errors.As(err, &known):
				reply["error"] = known
			case err != nil:
				reply["error"] = refusalRPC(err)
			default:
				reply["result"] = result
			}
			return writeJSON(c, http.StatusOK, reply)
		}
		body, err := readBody(c, 2*maxRequestBody)
		if err != nil {
			return err
		}
		if json.Unmarshal(body, &req) != nil {
			return answer(nil, &rpcError{Code: -32700, Message: "The request is not valid JSON-RPC"})
		}
		if req.JSONRPC != "2.0" || req.Method == "" {
			return answer(nil, &rpcError{Code: -32600, Message: `The request needs "jsonrpc": "2.0" and a method`})
		}
		if v := c.Request().Header.Get("A2A-Version"); v != "" && !strings.HasPrefix(v, "1.") {
			return answer(nil, &rpcError{Code: -32009, Message: "Only A2A " + a2aVersion + " is supported"})
		}
		switch req.Method {
		case "SendMessage":
			return answer(s.a2aSendMessage(c, clientAddress(c.Request()), req.Params))
		case "GetTask":
			var ask struct {
				ID string `json:"id"`
			}
			if json.Unmarshal(req.Params, &ask) != nil {
				return answer(nil, &rpcError{Code: -32602, Message: "params needs the task's id"})
			}
			run, err := s.Find(ask.ID)
			if err != nil {
				return answer(nil, &rpcError{Code: -32001, Message: asError(err).Message})
			}
			return answer(s.a2aTask(run, run.ID, nil), nil)
		case "CancelTask":
			return answer(nil, &rpcError{Code: -32002, Message: "Checks cannot be cancelled; they end by themselves within seconds"})
		case "ListTasks", "SendStreamingMessage", "SubscribeToTask":
			return answer(nil, &rpcError{Code: -32004, Message: req.Method + " is not supported"})
		case "CreateTaskPushNotificationConfig", "GetTaskPushNotificationConfig", "ListTaskPushNotificationConfigs", "DeleteTaskPushNotificationConfig":
			return answer(nil, &rpcError{Code: -32003, Message: "Push notifications are not supported"})
		case "GetExtendedAgentCard":
			return answer(nil, &rpcError{Code: -32007, Message: "There is no extended card"})
		}
		return answer(nil, &rpcError{Code: -32601, Message: "No such method"})
	})
}

// a2aSendMessage starts the check a message asks for. One it cannot read gets a message back that
// says how to ask, which an agent can act on.
func (s *Service) a2aSendMessage(c echo.Context, client netip.Addr, params json.RawMessage) (any, error) {
	var send a2aSend
	if err := json.Unmarshal(params, &send); err != nil || send.Message == nil || len(send.Message.Parts) == 0 {
		return nil, &rpcError{Code: -32602, Message: "params needs a message with parts"}
	}
	if send.Message.TaskID != "" {
		return nil, &rpcError{Code: -32004, Message: "A check takes no further messages; send a new one without a taskId"}
	}
	check, ok, err := readCheck(send.Message.Parts)
	if err != nil {
		return nil, err
	}
	if !ok {
		reply := map[string]any{"messageId": "help-" + send.Message.MessageID, "role": "ROLE_AGENT", "parts": []a2aPart{{Text: a2aHelp, MediaType: "text/plain"}}}
		if send.Message.ContextID != "" {
			reply["contextId"] = send.Message.ContextID
		}
		return map[string]any{"message": reply}, nil
	}
	run, err := s.Start(client, check)
	if err != nil {
		return nil, err
	}
	if !send.Configuration.ReturnImmediately {
		if err := run.Wait(c.Request().Context()); err != nil {
			return nil, err
		}
	}
	contextID := send.Message.ContextID
	if contextID == "" {
		contextID = run.ID
	}
	return map[string]any{"task": s.a2aTask(run, contextID, send.Configuration.AcceptedOutputModes)}, nil
}

// readCheck finds the check in a message. ok is false when there is none.
func readCheck(parts []a2aPart) (check Request, ok bool, err error) {
	for _, p := range parts {
		text := strings.TrimSpace(p.Text)
		if len(p.Data) > 0 {
			text = string(bytes.TrimSpace(p.Data))
		}
		if strings.HasPrefix(text, "{") {
			err := decode(json.RawMessage(text), &check)
			return check, true, err
		}
		words := strings.Fields(text)
		if len(words) >= 2 && slices.Contains([]string{typeHTTP, typeDNS, typePing}, strings.ToLower(words[0])) {
			return Request{Type: words[0], Target: words[1], Locations: words[2:]}, true, nil
		}
	}
	return check, false, nil
}

// a2aTask is a run as a task: a table, or everything as JSON for a caller that takes only that.
func (s *Service) a2aTask(run *Run, contextID string, modes []string) any {
	v := s.view(run)
	task := map[string]any{"id": run.ID, "contextId": contextID, "metadata": map[string]any{"url": v.URL}}
	const layout = "2006-01-02T15:04:05.000Z"
	if !v.Complete {
		task["status"] = map[string]any{"state": "TASK_STATE_WORKING", "timestamp": v.CreatedAt.Format(layout)}
		return task
	}
	task["status"] = map[string]any{"state": "TASK_STATE_COMPLETED", "timestamp": v.CreatedAt.Format(layout)}
	var part any = a2aPart{Text: s.markdown(run), MediaType: typeMarkdown}
	if slices.Contains(modes, "application/json") && !slices.ContainsFunc(modes, func(m string) bool { return strings.HasPrefix(m, "text/") }) {
		part = map[string]any{"data": v, "mediaType": "application/json"}
	}
	task["artifacts"] = []any{map[string]any{"artifactId": "result", "name": "What each place saw", "parts": []any{part}}}
	return task
}

// refusalRPC keeps the API's code and wait on an error that JSON-RPC has no number for.
func refusalRPC(err error) *rpcError {
	e := asError(err)
	out := &rpcError{Code: -32000, Message: e.Message, Data: e.Extensions()}
	switch e.Code {
	case "invalid_request", "blocked", "location_unavailable":
		out.Code = -32602
	case "internal":
		out.Code = -32603
	}
	return out
}
