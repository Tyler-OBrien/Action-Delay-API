package live

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/vmihailenco/msgpack/v5"
	"github.com/vmihailenco/msgpack/v5/msgpcode"
)

// The parts of SignalR's hub protocol that this hub needs. The specification is
// https://github.com/dotnet/aspnetcore/blob/main/src/SignalR/docs/specs/HubProtocol.md

const (
	invocation       = 1
	completion       = 3
	streamInvocation = 4
	ping             = 6
	closing          = 7
)

// message is what a visitor sent: only the fields of an invocation matter.
type message struct {
	Type         int               `json:"type"`
	InvocationID string            `json:"invocationId"`
	Target       string            `json:"target"`
	Arguments    []json.RawMessage `json:"arguments"`
}

// text returns the only argument, which every method here takes at most one of.
func (m message) text() (string, error) {
	if len(m.Arguments) != 1 {
		return "", errors.New("one argument is needed")
	}
	var text string
	err := json.Unmarshal(m.Arguments[0], &text)
	return text, err
}

// protocol is one of the two ways to write the messages. The visitor picks one.
type protocol interface {
	// decode reads the messages in one WebSocket frame.
	decode(frame []byte) ([]message, error)
	invocation(target, subject string, update any) ([]byte, error)
	completion(id, failure string) []byte
	ping() []byte
	close(reason string, reconnect bool) []byte
}

// jsonProtocol ends each message with the byte 0x1e.
type jsonProtocol struct{}

const recordEnd = '\x1e'

func (jsonProtocol) decode(frame []byte) ([]message, error) {
	var messages []message
	for len(frame) > 0 {
		record, rest, found := bytes.Cut(frame, []byte{recordEnd})
		if !found {
			return nil, errors.New("a message without its end")
		}
		var m message
		if err := json.Unmarshal(record, &m); err != nil {
			return nil, err
		}
		messages = append(messages, m)
		frame = rest
	}
	return messages, nil
}

func (jsonProtocol) encode(v any) ([]byte, error) {
	raw, err := json.Marshal(v)
	return append(raw, recordEnd), err
}

func (p jsonProtocol) invocation(target, subject string, update any) ([]byte, error) {
	return p.encode(struct {
		Type      int    `json:"type"`
		Target    string `json:"target"`
		Arguments []any  `json:"arguments"`
	}{invocation, target, []any{subject, update}})
}

func (p jsonProtocol) completion(id, failure string) []byte {
	answer := map[string]any{"type": completion, "invocationId": id, "result": nil}
	if failure != "" {
		delete(answer, "result")
		answer["error"] = failure
	}
	raw, _ := p.encode(answer)
	return raw
}

func (jsonProtocol) ping() []byte { return append([]byte(`{"type":6}`), recordEnd) }

func (p jsonProtocol) close(reason string, reconnect bool) []byte {
	raw, _ := p.encode(struct {
		Type      int    `json:"type"`
		Error     string `json:"error,omitempty"`
		Reconnect bool   `json:"allowReconnect"`
	}{closing, reason, reconnect})
	return raw
}

// binaryProtocol writes each message as a MessagePack array with its length in front.
type binaryProtocol struct{}

func (binaryProtocol) decode(frame []byte) ([]message, error) {
	var messages []message
	for len(frame) > 0 {
		size, prefix := binary.Uvarint(frame)
		if prefix <= 0 || size > uint64(len(frame)-prefix) {
			return nil, errors.New("a message without its end")
		}
		m, err := decodeBinary(frame[prefix : prefix+int(size)])
		if err != nil {
			return nil, err
		}
		messages = append(messages, m)
		frame = frame[prefix+int(size):]
	}
	return messages, nil
}

// decodeBinary reads [type, headers, invocation ID, target, [arguments], ...]. It takes the fields
// one by one, because the library trusts the length that a list or a map claims to have.
func decodeBinary(raw []byte) (message, error) {
	decoder := msgpack.NewDecoder(bytes.NewReader(raw))
	fields, err := listLength(decoder, len(raw))
	if err != nil {
		return message{}, err
	}
	if fields == 0 {
		return message{}, errors.New("an empty message")
	}
	kind, err := decoder.DecodeInt()
	if err != nil {
		return message{}, err
	}
	m := message{Type: kind}
	if kind != invocation && kind != streamInvocation {
		return m, nil
	}
	if fields < 5 {
		return m, errors.New("an invocation with too few fields")
	}
	if err := decoder.Skip(); err != nil {
		return m, err
	}
	if m.InvocationID, err = decoder.DecodeString(); err != nil { // nil when no answer is wanted
		return m, err
	}
	if m.Target, err = decoder.DecodeString(); err != nil {
		return m, err
	}
	arguments, err := listLength(decoder, len(raw))
	if err != nil {
		return m, err
	}
	for range arguments {
		text, err := decodeArgument(decoder)
		if err != nil {
			return m, err
		}
		m.Arguments = append(m.Arguments, text)
	}
	return m, nil
}

// listLength reads how long a list is. Every item takes at least one of the message's bytes.
func listLength(decoder *msgpack.Decoder, bytes int) (int, error) {
	length, err := decoder.DecodeArrayLen()
	if err != nil {
		return 0, err
	}
	if length > bytes {
		return 0, errors.New("a list longer than its message")
	}
	return max(length, 0), nil // -1 is nil
}

// decodeArgument returns a text as JSON. All methods here take one, so anything else becomes a
// number, which text() refuses.
func decodeArgument(decoder *msgpack.Decoder) (json.RawMessage, error) {
	code, err := decoder.PeekCode()
	if err != nil {
		return nil, err
	}
	if code != msgpcode.Nil && !msgpcode.IsString(code) {
		return json.RawMessage("0"), decoder.Skip()
	}
	text, err := decoder.DecodeString()
	if err != nil {
		return nil, err
	}
	return json.Marshal(text)
}

func (binaryProtocol) encode(fields ...any) ([]byte, error) {
	var body bytes.Buffer
	encoder := msgpack.NewEncoder(&body)
	encoder.UseCompactInts(true)
	if err := encoder.Encode(fields); err != nil {
		return nil, err
	}
	return append(binary.AppendUvarint(nil, uint64(body.Len())), body.Bytes()...), nil
}

func (p binaryProtocol) invocation(target, subject string, update any) ([]byte, error) {
	return p.encode(invocation, map[string]string{}, nil, target, []any{subject, update}, []string{})
}

func (p binaryProtocol) completion(id, failure string) []byte {
	// The third field says what follows: 1 an error, 2 nothing, 3 a result.
	fields := []any{completion, map[string]string{}, id, 3, nil}
	if failure != "" {
		fields = []any{completion, map[string]string{}, id, 1, failure}
	}
	raw, _ := p.encode(fields...)
	return raw
}

func (p binaryProtocol) ping() []byte {
	raw, _ := p.encode(ping)
	return raw
}

func (p binaryProtocol) close(reason string, reconnect bool) []byte {
	var failure any
	if reason != "" {
		failure = reason
	}
	raw, _ := p.encode(closing, failure, reconnect)
	return raw
}

// handshake reads the first message, in which the visitor picks the protocol. It is always JSON.
func handshake(frame []byte) (protocol, error) {
	record, _, found := bytes.Cut(frame, []byte{recordEnd})
	var request struct {
		Protocol string `json:"protocol"`
		Version  int    `json:"version"`
	}
	if !found || json.Unmarshal(record, &request) != nil {
		return nil, errors.New("Handshake was not understood.")
	}
	if request.Version < 1 || request.Version > 2 {
		return nil, fmt.Errorf("The server does not support version %d of the '%s' protocol.", request.Version, request.Protocol)
	}
	switch request.Protocol {
	case "json":
		return jsonProtocol{}, nil
	case "messagepack":
		return binaryProtocol{}, nil
	default:
		return nil, fmt.Errorf("The protocol '%s' is not supported.", request.Protocol)
	}
}

// JobUpdate is the state of a job's current run. In JSON its fields start with a small letter, in
// MessagePack with a capital, as .NET wrote them.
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
