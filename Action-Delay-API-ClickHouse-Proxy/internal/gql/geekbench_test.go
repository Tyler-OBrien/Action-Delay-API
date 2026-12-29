package gql

import (
	"strings"
	"testing"
)

func TestGeekbenchVersions(t *testing.T) {
	for _, metric := range []string{"Geekbenchsingle", "Geekbenchmulti", "Geekbench7single", "Geekbench7multi"} {
		t.Run(metric, func(t *testing.T) {
			schema, executor := newSchema(t)
			mustRun(t, schema, `{ yabs(from:"2026-08-01T00:00:00Z",to:"2026-08-02T00:00:00Z",source:["githubactions"]) { points { time source median`+metric+` } } }`)
			if !strings.Contains(executor.last(), "median("+strings.ToLower(metric)+")") {
				t.Fatalf("missing score column in SQL: %s", executor.last())
			}
		})
	}
}
