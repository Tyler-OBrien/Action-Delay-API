package obs

import (
	"context"
	"io"
	"log/slog"
	"testing"

	sdkmetric "go.opentelemetry.io/otel/sdk/metric"
	"go.opentelemetry.io/otel/sdk/metric/metricdata"
)

// newManualObs builds an Obs whose meter provider feeds a ManualReader so a test
// can Collect and inspect recorded instruments.
func newManualObs(t *testing.T) (*Obs, *sdkmetric.ManualReader) {
	t.Helper()
	reader := sdkmetric.NewManualReader()
	o := &Obs{
		Logger: slog.New(slog.NewTextHandler(io.Discard, nil)),
		mp:     sdkmetric.NewMeterProvider(sdkmetric.WithReader(reader)),
	}
	if err := o.initInstruments(); err != nil {
		t.Fatalf("initInstruments: %v", err)
	}
	return o, reader
}

// collect returns the recorded metrics keyed by instrument name.
func collect(t *testing.T, reader *sdkmetric.ManualReader) map[string]metricdata.Metrics {
	t.Helper()
	var rm metricdata.ResourceMetrics
	if err := reader.Collect(context.Background(), &rm); err != nil {
		t.Fatalf("collect: %v", err)
	}
	out := map[string]metricdata.Metrics{}
	for _, sm := range rm.ScopeMetrics {
		for _, m := range sm.Metrics {
			out[m.Name] = m
		}
	}
	return out
}

func intHistSum(t *testing.T, m metricdata.Metrics) (int64, string) {
	t.Helper()
	h, ok := m.Data.(metricdata.Histogram[int64])
	if !ok || len(h.DataPoints) != 1 {
		t.Fatalf("%s: not a single-datapoint int64 histogram: %T", m.Name, m.Data)
	}
	dp := h.DataPoints[0]
	outcome, _ := dp.Attributes.Value("outcome")
	return dp.Sum, outcome.AsString()
}

func floatHistSum(t *testing.T, m metricdata.Metrics) (float64, string) {
	t.Helper()
	h, ok := m.Data.(metricdata.Histogram[float64])
	if !ok || len(h.DataPoints) != 1 {
		t.Fatalf("%s: not a single-datapoint float64 histogram: %T", m.Name, m.Data)
	}
	dp := h.DataPoints[0]
	outcome, _ := dp.Attributes.Value("outcome")
	return dp.Sum, outcome.AsString()
}

func TestRecordUpstreamWithSummary(t *testing.T) {
	o, reader := newManualObs(t)
	o.RecordUpstream(context.Background(), "rewritten", UpstreamStats{
		ReadRows: 100, ReadBytes: 200, ResultRows: 5,
		ServerMs: 1.5, TotalMs: 3.0, HasSummary: true,
	})
	m := collect(t, reader)

	checkInt := func(name string, want int64) {
		got, outcome := intHistSum(t, m[name])
		if got != want {
			t.Errorf("%s sum: got %d want %d", name, got, want)
		}
		if outcome != "rewritten" {
			t.Errorf("%s outcome: got %q want rewritten", name, outcome)
		}
	}
	checkInt("adp.upstream.read_rows", 100)
	checkInt("adp.upstream.read_bytes", 200)
	checkInt("adp.upstream.result_rows", 5)

	if got, outcome := floatHistSum(t, m["adp.upstream.server_ms"]); got != 1.5 || outcome != "rewritten" {
		t.Errorf("server_ms: got %v/%q want 1.5/rewritten", got, outcome)
	}
	if got, outcome := floatHistSum(t, m["adp.request.duration_ms"]); got != 3.0 || outcome != "rewritten" {
		t.Errorf("request.duration_ms: got %v/%q want 3.0/rewritten", got, outcome)
	}
}

func TestRecordUpstreamNoSummary(t *testing.T) {
	o, reader := newManualObs(t)
	o.RecordUpstream(context.Background(), "forwarded", UpstreamStats{
		TotalMs: 7.0, HasSummary: false,
	})
	m := collect(t, reader)

	if _, ok := m["adp.request.duration_ms"]; !ok {
		t.Fatal("request.duration_ms should be recorded even without a summary")
	}
	if got, outcome := floatHistSum(t, m["adp.request.duration_ms"]); got != 7.0 || outcome != "forwarded" {
		t.Errorf("request.duration_ms: got %v/%q want 7.0/forwarded", got, outcome)
	}
	for _, name := range []string{"adp.upstream.read_rows", "adp.upstream.read_bytes", "adp.upstream.result_rows", "adp.upstream.server_ms"} {
		if _, ok := m[name]; ok {
			t.Errorf("%s should not be recorded when HasSummary is false", name)
		}
	}
}

// Noop's nil instruments must make RecordUpstream a safe no-op.
func TestRecordUpstreamNoopSafe(t *testing.T) {
	Noop().RecordUpstream(context.Background(), "forwarded", UpstreamStats{TotalMs: 1, HasSummary: true})
}
