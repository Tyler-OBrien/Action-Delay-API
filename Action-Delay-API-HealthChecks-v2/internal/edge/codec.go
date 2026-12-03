package edge

import (
	_ "embed"
	"fmt"

	"github.com/klauspost/compress/zstd"
)

// The dictionary is a shared artifact: byte-identical copies live in the C# Core and Worker,
// Action-Delay-API-API-v2's signalr bridge, and the Go worker/cli. A frame compressed with
// one is only readable by a peer holding the same bytes, so codec_internal_test.go asserts
// its digest - a one-sided update has to fail loudly rather than corrupt every probe.
//
//go:embed customdict.zstd
var zstdDict []byte

// codec is the zstd dictionary encoder/decoder pair shared by every request.
//
// EncodeAll and DecodeAll are stateless and safe for concurrent use, so one instance serves
// the whole fan-out; there is no need to pool them.
type codec struct {
	encoder *zstd.Encoder
	decoder *zstd.Decoder
}

func newCodec(dict []byte) (*codec, error) {
	encoder, err := zstd.NewWriter(nil, zstd.WithEncoderDict(dict))
	if err != nil {
		return nil, fmt.Errorf("zstd encoder with dictionary: %w", err)
	}
	// Bound the decode: the reply is attacker-influenced if a worker or the broker is ever
	// compromised, and our payloads are kilobytes.
	decoder, err := zstd.NewReader(nil, zstd.WithDecoderDicts(dict), zstd.WithDecoderMaxMemory(8<<20))
	if err != nil {
		return nil, fmt.Errorf("zstd decoder with dictionary: %w", err)
	}
	return &codec{encoder: encoder, decoder: decoder}, nil
}

func (c *codec) encode(data []byte) []byte {
	return c.encoder.EncodeAll(data, nil)
}

func (c *codec) decode(data []byte) ([]byte, error) {
	return c.decoder.DecodeAll(data, nil)
}

func (c *codec) close() {
	c.encoder.Close()
	c.decoder.Close()
}
