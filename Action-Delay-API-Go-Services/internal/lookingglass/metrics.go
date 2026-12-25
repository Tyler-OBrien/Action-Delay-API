package lookingglass

import "github.com/prometheus/client_golang/prometheus"

type metrics struct {
	runs, refused, tests, bytes *prometheus.CounterVec
}

func newMetrics(registry prometheus.Registerer, fleet *Fleet) *metrics {
	counter := func(name, help string, labels ...string) *prometheus.CounterVec {
		return prometheus.NewCounterVec(prometheus.CounterOpts{Namespace: "looking_glass", Name: name, Help: help}, labels)
	}
	m := &metrics{
		runs:    counter("runs_total", "Runs by type, started or answered with an earlier run (reused).", "type", "outcome"),
		refused: counter("refused_total", "Requests turned down, by reason.", "code"),
		tests:   counter("tests_total", "Checks by one location, by outcome (ok, or the kind of failure).", "type", "location", "outcome"),
		bytes:   counter("received_bytes_total", "Response bytes counted against each location's daily limit.", "location"),
	}
	if registry != nil {
		registry.MustRegister(m.runs, m.refused, m.tests, m.bytes,
			prometheus.NewGaugeFunc(prometheus.GaugeOpts{Namespace: "looking_glass", Name: "locations_available", Help: "Locations that can take checks."},
				func() float64 { return float64(count(fleet.Locations())) }))
	}
	return m
}
