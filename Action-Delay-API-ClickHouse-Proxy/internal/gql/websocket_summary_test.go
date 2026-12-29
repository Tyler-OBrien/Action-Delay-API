package gql

import (
	"fmt"
	"strings"
	"testing"
)

func TestWebsocketSummaryWindow(t *testing.T) {
	s, fe := newSchema(t)
	fe.body = `{"data":[{"source":"Bunny","medianDuration":90000,"count":11,"lastReportedAt":"2026-08-31 12:00:00"}]}`
	result := mustRun(t, s, `{ a: websocketMonitoringSummary(from:"2026-08-01T00:00:00Z", to:"2026-09-01T00:00:00Z", source:["Bunny"], closecode:["NormalClosure"]) { ...S } } fragment S on WebsocketMonitoringSummaryPoint { source medianDuration count lastReportedAt }`)
	sql := fe.last()
	for _, want := range []string{"(closedby = '' OR pongsrecv > 0)", "medianExact(`duration`)", "count()", "max(`timestamp`)", "GROUP BY `source`", "`source` IN ('Bunny')", "`closecode` IN ('NormalClosure')", "`timestamp` >= toDateTime(", "`timestamp` <= toDateTime("} {
		if !strings.Contains(sql, want) {
			t.Errorf("missing %s in %s", want, sql)
		}
	}
	if strings.Contains(sql, "toStartOfInterval") {
		t.Fatal("window summary must not bucket reports")
	}
	if fe.maxRows != testCfg(t).GraphQL.MaxRows {
		t.Fatal("summary did not preserve row cap")
	}
	rows := result.Data.(map[string]any)["a"].([]any)
	row := rows[0].(map[string]any)
	if row["medianDuration"] != float64(90000) || row["count"] != float64(11) {
		t.Fatalf("unexpected summary: %#v", row)
	}
	if row["lastReportedAt"] != "2026-08-31T12:00:00Z" {
		t.Fatalf("unexpected date: %#v", row)
	}
}

func TestWebsocketSummaryLimitsAndEmpty(t *testing.T) {
	s, fe := newSchema(t)
	const bounds = `from:"2026-08-01T00:00:00Z", to:"2026-09-01T00:00:00Z"`
	mustRun(t, s, `{ websocketMonitoringSummary(`+bounds+`, source:[]) { count } }`)
	if len(fe.sql) != 0 {
		t.Fatal("empty filter must not scan")
	}
	if result := run(t, s, `{ websocketMonitoringSummary(from:"2020-01-01T00:00:00Z", to:"2026-09-01T00:00:00Z") { count } }`); len(result.Errors) == 0 {
		t.Fatal("unbounded range accepted")
	}
	roots := []string{}
	for i := 0; i <= testCfg(t).GraphQL.MaxRootFields; i++ {
		roots = append(roots, fmt.Sprintf("s%d: websocketMonitoringSummary(%s) { count }", i, bounds))
	}
	if _, err := checkDocument(`{ ...Roots } fragment Roots on Query { `+strings.Join(roots, " ")+` }`, &testCfg(t).GraphQL); err == nil {
		t.Fatal("root limit bypassed")
	}
	mustRun(t, s, `{ websocketMonitoringSummary(`+bounds+`, source:["x' OR 1=1 --"]) { count } }`)
	if !strings.Contains(fe.last(), `x\' OR 1=1 --`) {
		t.Fatal("filter was not escaped")
	}
}

func TestWebsocketDailyBuckets(t *testing.T) {
	s, fe := newSchema(t)
	mustRun(t, s, `{ websocketMonitoring(from:"2026-08-01T06:00:00Z", to:"2026-09-01T12:00:00Z", daily:true) { points { time source medianDuration count } } }`)
	for _, want := range []string{"INTERVAL 1440 MINUTE", "count()", "median(duration)"} {
		if !strings.Contains(fe.last(), want) {
			t.Fatalf("missing %s in %s", want, fe.last())
		}
	}
}

// Verify the additive fields use inclusive raw-report thresholds, not daily aggregates.
func TestWebsocketSummaryThresholds(t *testing.T) {
	s, fe := newSchema(t)
	fe.body = `{"data":[{"source":"Bunny","medianDuration":3600000,"p10Duration":0,"p90Duration":86400000,"count":7,"atLeast1HourCount":5,"atLeast6HoursCount":3,"atLeast24HoursCount":1}]}`
	result := mustRun(t, s, `{ websocketMonitoringSummary(from:"2026-08-01T00:00:00Z",to:"2026-09-01T00:00:00Z") { source medianDuration p10Duration p90Duration count atLeast1HourCount atLeast6HoursCount atLeast24HoursCount } }`)
	for _, expression := range []string{"quantileExact(0.1)(`duration`) AS p10Duration", "quantileExact(0.9)(`duration`) AS p90Duration", "countIf(`duration` >= 3600000) AS atLeast1HourCount", "countIf(`duration` >= 21600000) AS atLeast6HoursCount", "countIf(`duration` >= 86400000) AS atLeast24HoursCount"} {
		if !strings.Contains(fe.last(), expression) {
			t.Fatalf("missing %s in %s", expression, fe.last())
		}
	}
	row := result.Data.(map[string]any)["websocketMonitoringSummary"].([]any)[0].(map[string]any)
	for key, want := range map[string]float64{"p10Duration": 0, "p90Duration": 86400000, "atLeast1HourCount": 5, "atLeast6HoursCount": 3, "atLeast24HoursCount": 1} {
		if row[key] != want {
			t.Errorf("%s: got %v want %v", key, row[key], want)
		}
	}
}
