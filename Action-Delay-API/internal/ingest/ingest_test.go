package ingest

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestAllowedTable(t *testing.T) {
	for table, want := range map[string]bool{
		"cron": true, "yabs_results": true, "_x1": true,
		"job_runs": false, "JOB_RUNS_perf": false, "api_errors": false, "Api_Errors_AI": false,
		"": false, "1x": false, "a b": false, "a`b": false, "system.tables": false,
	} {
		assert.Equal(t, want, allowedTable(table), table)
	}
}

func TestRows_Refused(t *testing.T) {
	w := &Writer{}
	assert.ErrorIs(t, w.Rows(t.Context(), []Row{{Table: "job_runs", Data: json.RawMessage(`{}`)}}), ErrTable)
	assert.EqualError(t, w.Rows(t.Context(), []Row{{Table: "cron", Data: json.RawMessage(`{"a b":1}`)}}), "Invalid column name for cron")
	assert.NoError(t, w.Rows(t.Context(), []Row{{Table: "cron", Data: json.RawMessage(`"text"`)}, {Table: "cron", Data: json.RawMessage(`null`)}}), "skipped")
}

func TestRound(t *testing.T) {
	for value, want := range map[string]string{
		"12": "12", "1.5": "2", "2.5": "2", "-0.2": "0", "1e3": "1000", "18446744073709551615": "18446744073709551615",
		`"1.5"`: `"1.5"`, "true": "true", "null": "null",
	} {
		assert.Equal(t, want, string(round(json.RawMessage(value))), value)
	}
	for columnType, want := range map[string]bool{
		"UInt64": true, "Int8": true, "Nullable(UInt32)": true, "LowCardinality(Nullable(Int64))": true,
		"Float64": false, "String": false, "IntervalDay": false, "Array(UInt8)": false, "": false,
	} {
		assert.Equal(t, want, isInteger(columnType), columnType)
	}
}
