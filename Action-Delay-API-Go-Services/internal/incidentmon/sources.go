package incidentmon

import (
	"context"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Querier runs a ClickHouse SELECT and returns the rows as text columns.
type Querier interface {
	Query(ctx context.Context, query string) ([][]string, error)
}

// ClickHouseMetrics reads what the rules need, one query per kind for all jobs at once. (The
// .NET service ran two or three queries per job per round.)
type ClickHouseMetrics struct {
	DB Querier
}

// ErrorCounts implements Metrics.
func (m ClickHouseMetrics) ErrorCounts(ctx context.Context) (map[string]uint64, error) {
	rows, err := m.DB.Query(ctx, "SELECT job_name, count() FROM api_errors WHERE run_time > now() - INTERVAL 2 MINUTE GROUP BY job_name")
	if err != nil {
		return nil, err
	}
	counts := make(map[string]uint64, len(rows))
	for _, row := range rows {
		if len(row) != 2 {
			return nil, fmt.Errorf("api_errors: unexpected row %q", row)
		}
		if counts[row[0]], err = strconv.ParseUint(row[1], 10, 64); err != nil {
			return nil, fmt.Errorf("api_errors: %w", err)
		}
	}
	return counts, nil
}

// Baselines implements Metrics: two days of run lengths per job.
func (m ClickHouseMetrics) Baselines(ctx context.Context) (map[string]Baseline, error) {
	rows, err := m.DB.Query(ctx, "SELECT job_name, stddevPop(run_length), median(run_length) FROM job_runs WHERE run_time > now() - INTERVAL 2 DAY GROUP BY job_name")
	if err != nil {
		return nil, err
	}
	baselines := make(map[string]Baseline, len(rows))
	for _, row := range rows {
		if len(row) != 3 {
			return nil, fmt.Errorf("job_runs baseline: unexpected row %q", row)
		}
		var baseline Baseline
		if baseline.StdDev, err = strconv.ParseFloat(row[1], 64); err != nil {
			return nil, fmt.Errorf("job_runs baseline: %w", err)
		}
		if baseline.Median, err = strconv.ParseFloat(row[2], 64); err != nil {
			return nil, fmt.Errorf("job_runs baseline: %w", err)
		}
		baselines[row[0]] = baseline
	}
	return baselines, nil
}

// RecentMedians implements Metrics: the last five minutes per job.
func (m ClickHouseMetrics) RecentMedians(ctx context.Context) (map[string]float64, error) {
	rows, err := m.DB.Query(ctx, "SELECT job_name, median(run_length) FROM job_runs WHERE run_time > now() - INTERVAL 5 MINUTE GROUP BY job_name")
	if err != nil {
		return nil, err
	}
	medians := make(map[string]float64, len(rows))
	for _, row := range rows {
		if len(row) != 2 {
			return nil, fmt.Errorf("job_runs recent: unexpected row %q", row)
		}
		if medians[row[0]], err = strconv.ParseFloat(row[1], 64); err != nil {
			return nil, fmt.Errorf("job_runs recent: %w", err)
		}
	}
	return medians, nil
}

// Latest implements Metrics: the newest row per source in a table with source and timestamp
// columns, looking back StalenessLookback.
func (m ClickHouseMetrics) Latest(ctx context.Context, table string, sources []string) (map[string]time.Time, error) {
	quoted := make([]string, len(sources))
	for i, source := range sources {
		quoted[i] = "'" + strings.NewReplacer(`\`, `\\`, `'`, `\'`).Replace(source) + "'"
	}
	rows, err := m.DB.Query(ctx, fmt.Sprintf(
		"SELECT source, toUnixTimestamp(max(timestamp)) FROM %s WHERE source IN (%s) AND timestamp > now() - INTERVAL %d HOUR GROUP BY source",
		table, strings.Join(quoted, ", "), int(StalenessLookback/time.Hour)))
	if err != nil {
		return nil, err
	}
	latest := make(map[string]time.Time, len(rows))
	for _, row := range rows {
		if len(row) != 2 {
			return nil, fmt.Errorf("%s: unexpected row %q", table, row)
		}
		seconds, err := strconv.ParseInt(row[1], 10, 64)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", table, err)
		}
		latest[row[0]] = time.Unix(seconds, 0)
	}
	return latest, nil
}

// PostgresStore reads Core's "Jobs" table and writes its "Incident" table.
type PostgresStore struct {
	Pool *pgxpool.Pool
}

// Jobs implements Store.
func (s PostgresStore) Jobs(ctx context.Context) ([]Job, error) {
	rows, err := s.Pool.Query(ctx, `SELECT "InternalJobName", "JobName", "JobType",
		coalesce("CurrentRunStatus", ''), "CurrentRunLengthMs"::float8,
		coalesce("LastRunStatus", ''), "LastRunLengthMs"::float8
		FROM "Jobs" ORDER BY "InternalJobName"`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (Job, error) {
		var job Job
		err := row.Scan(&job.InternalName, &job.Name, &job.Type, &job.CurrentStatus, &job.CurrentMs, &job.LastStatus, &job.LastMs)
		return job, err
	})
}

// ActiveIncidents implements Store. If a rule has more than one active row, the oldest is used.
func (s PostgresStore) ActiveIncidents(ctx context.Context) (map[string]*Incident, error) {
	rows, err := s.Pool.Query(ctx, `SELECT "Id"::text, "RuleId", "InternalRuleId", "Target", "TargetType", "Type",
		"StartedAt", "CurrentValue", "ThresholdValue"
		FROM "Incident" WHERE "Active" ORDER BY "StartedAt" DESC`)
	if err != nil {
		return nil, err
	}
	incidents, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (*Incident, error) {
		var incident Incident
		err := row.Scan(&incident.ID, &incident.RuleID, &incident.InternalRuleID, &incident.Target, &incident.TargetType,
			&incident.Type, &incident.StartedAt, &incident.CurrentValue, &incident.ThresholdValue)
		return &incident, err
	})
	if err != nil {
		return nil, err
	}
	active := make(map[string]*Incident, len(incidents))
	for _, incident := range incidents {
		active[incident.RuleID] = incident
	}
	return active, nil
}

// Create implements Store.
func (s PostgresStore) Create(ctx context.Context, incident *Incident) error {
	_, err := s.Pool.Exec(ctx, `INSERT INTO "Incident"
		("Id", "RuleId", "InternalRuleId", "Target", "TargetType", "Type", "StartedAt", "EndedAt", "Active",
		 "CurrentValue", "ThresholdValue", "LastEditDate")
		VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, NULL, TRUE, $8, $9, now())`,
		incident.ID, incident.RuleID, incident.InternalRuleID, incident.Target, int(incident.TargetType), incident.Type,
		incident.StartedAt, incident.CurrentValue, incident.ThresholdValue)
	return err
}

// Update implements Store.
func (s PostgresStore) Update(ctx context.Context, incident *Incident) error {
	_, err := s.Pool.Exec(ctx, `UPDATE "Incident" SET "CurrentValue" = $2, "ThresholdValue" = $3, "LastEditDate" = now()
		WHERE "Id" = $1::uuid`, incident.ID, incident.CurrentValue, incident.ThresholdValue)
	return err
}

// End implements Store.
func (s PostgresStore) End(ctx context.Context, incident *Incident) error {
	_, err := s.Pool.Exec(ctx, `UPDATE "Incident" SET "CurrentValue" = $2, "ThresholdValue" = $3, "EndedAt" = $4,
		"Active" = FALSE, "LastEditDate" = now() WHERE "Id" = $1::uuid`,
		incident.ID, incident.CurrentValue, incident.ThresholdValue, incident.EndedAt)
	return err
}
