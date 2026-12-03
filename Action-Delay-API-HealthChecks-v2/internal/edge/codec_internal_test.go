package edge

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"strings"
	"testing"

	"github.com/klauspost/compress/zstd"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-api-healthchecks/v2/internal/config"
)

// dictDigest pins the shared compression dictionary. Byte-identical copies live in the C#
// Core and Worker, the Go worker and cli, and Action-Delay-API-API-v2's signalr bridge. A
// frame encoded against one dictionary cannot be decoded against another, so if someone
// regenerates it and updates only some copies, every probe silently breaks. Failing here is
// the cheap way to find that out.
const dictDigest = "1d6fdfc313b77cee46d0996e5a0447de9c9af5086738f454750086deae1eacae"

func TestEmbeddedDictionary_MatchesTheFleet(t *testing.T) {
	require.Len(t, zstdDict, 112640, "unexpected dictionary size")

	sum := sha256.Sum256(zstdDict)
	assert.Equal(t, dictDigest, hex.EncodeToString(sum[:]),
		"the embedded zstd dictionary changed; every other copy in the fleet must change with it")
}

func TestCodec_RoundTripsWithDictionary(t *testing.T) {
	c, err := newCodec(zstdDict)
	require.NoError(t, err)
	t.Cleanup(c.close)

	original, err := json.Marshal(HTTPRequest{
		URL:     "https://v6.tyler.ms/",
		Headers: map[string]string{"User-Agent": "Action-Delay-API Health Checks", "Worker": "LIS"},
	})
	require.NoError(t, err)

	compressed := c.encode(original)
	require.NotEmpty(t, compressed)

	decompressed, err := c.decode(compressed)
	require.NoError(t, err)
	assert.JSONEq(t, string(original), string(decompressed))
}

func TestCodec_FramesCarryTheDictionaryID(t *testing.T) {
	// The dictionary ID in the frame header is what lets the C# peer pick the right
	// dictionary. A plain decoder must therefore refuse the frame rather than quietly
	// producing garbage - that refusal is the evidence the dictionary was actually used.
	c, err := newCodec(zstdDict)
	require.NoError(t, err)
	t.Cleanup(c.close)

	compressed := c.encode([]byte(strings.Repeat(`{"URL":"https://v4.tyler.ms/"}`, 20)))

	plain, err := zstd.NewReader(nil)
	require.NoError(t, err)
	t.Cleanup(plain.Close)

	_, err = plain.DecodeAll(compressed, nil)
	assert.Error(t, err, "a dictionary-less decoder must not be able to read a dictionary frame")
}

func TestCodec_StillReadsPlainFrames(t *testing.T) {
	// Registering a dictionary does not make it mandatory: frames encoded without one carry
	// no dictionary ID and decode normally. That matters because the uncompressed/plain path
	// is the supported fallback if anything ever goes wrong with dictionary compression.
	c, err := newCodec(zstdDict)
	require.NoError(t, err)
	t.Cleanup(c.close)

	plain, err := zstd.NewWriter(nil)
	require.NoError(t, err)
	t.Cleanup(func() { _ = plain.Close() })

	decoded, err := c.decode(plain.EncodeAll([]byte(`{"URL":"x"}`), nil))
	require.NoError(t, err)
	assert.JSONEq(t, `{"URL":"x"}`, string(decoded))
}

func TestHTTPResponse_DecodesBothCasings(t *testing.T) {
	// C# workers emit camelCase; the Go worker emits PascalCase. Both are live on the fleet,
	// so both have to decode. This is the trap a strict JSON decoder would spring: it would
	// zero every field, read as "probe failed", and disable every location at once.
	tests := []struct {
		name string
		body string
	}{
		{
			"camelCase from the C# worker",
			`{"wasSuccess":true,"proxyFailure":false,"statusCode":200,"info":"ok","responseTimeMs":12.5}`,
		},
		{
			"PascalCase from the Go worker",
			`{"WasSuccess":true,"ProxyFailure":false,"StatusCode":200,"Info":"ok","ResponseTimeMs":12.5}`,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var got HTTPResponse
			require.NoError(t, json.Unmarshal([]byte(tt.body), &got))

			assert.True(t, got.WasSuccess)
			assert.False(t, got.ProxyFailure)
			assert.Equal(t, 200, got.StatusCode)
			assert.Equal(t, "ok", got.Info)
			require.NotNil(t, got.ResponseTimeMs)
			assert.InDelta(t, 12.5, *got.ResponseTimeMs, 0.0001)
		})
	}
}

func TestHTTPResponse_MissingFieldsReadAsFailure(t *testing.T) {
	// C# omits false and 0 on the wire, so an absent wasSuccess has to mean "not successful".
	var got HTTPResponse
	require.NoError(t, json.Unmarshal([]byte(`{"info":"boom","proxyFailure":true}`), &got))

	assert.False(t, got.WasSuccess)
	assert.True(t, got.ProxyFailure)
	assert.Equal(t, 0, got.StatusCode)
	assert.Nil(t, got.ResponseTimeMs)
}

func TestHTTPRequest_OmitsWorkerDefaults(t *testing.T) {
	get, either, yes, no := MethodGET, config.NetEither, true, false
	request := HTTPRequest{
		URL:                   "https://v4.tyler.ms/",
		Method:                &get,
		NetType:               &either,
		EnableConnectionReuse: &no,
		ReturnBody:            &yes,
		ReturnBodyOnError:     &yes,
	}
	request.omitDefaults()

	encoded, err := json.Marshal(request)
	require.NoError(t, err)

	body := string(encoded)
	for _, key := range []string{"Method", "NetType", "EnableConnectionReuse", "ReturnBody", "ReturnBodyOnError"} {
		assert.NotContains(t, body, key, "%s matches the worker default and should be omitted", key)
	}
	assert.Contains(t, body, `"URL":"https://v4.tyler.ms/"`)
}

func TestHTTPRequest_KeepsNonDefaultValues(t *testing.T) {
	post, v6, reuse, noBody := MethodPOST, config.NetIPv6, true, false
	request := HTTPRequest{
		URL:                   "https://v6.tyler.ms/",
		Method:                &post,
		NetType:               &v6,
		EnableConnectionReuse: &reuse,
		ReturnBody:            &noBody,
	}
	request.omitDefaults()

	encoded, err := json.Marshal(request)
	require.NoError(t, err)

	assert.JSONEq(t, `{
		"URL": "https://v6.tyler.ms/",
		"Method": 1,
		"NetType": 2,
		"EnableConnectionReuse": true,
		"ReturnBody": false
	}`, string(encoded), "enums must stay numeric and explicit false must survive")
}

func TestApplyLocationDefaults(t *testing.T) {
	v4 := config.NetIPv4
	override := "1.2.3.4"

	t.Run("hard override is carried through", func(t *testing.T) {
		var request HTTPRequest
		request.ApplyLocationDefaults(config.Location{Name: "HKG", NetType: &v4, DNSResolveOverride: &override})

		require.NotNil(t, request.NetType)
		assert.Equal(t, config.NetIPv4, *request.NetType)
		require.NotNil(t, request.DNSResolveOverride)
		assert.Equal(t, "1.2.3.4", *request.DNSResolveOverride)
	})

	t.Run("no override yields Either, which callers must replace", func(t *testing.T) {
		var request HTTPRequest
		request.ApplyLocationDefaults(config.Location{Name: "LIS"})

		require.NotNil(t, request.NetType)
		assert.Equal(t, config.NetEither, *request.NetType)
		assert.Nil(t, request.DNSResolveOverride)
	})
}
