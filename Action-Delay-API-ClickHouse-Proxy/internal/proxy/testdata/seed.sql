-- Deterministic seed: one row per hour over a 90-day window starting at
-- 2025-07-01T00:00:00Z (unix 1751328000). Values are constant per job so that
-- median/avg/max/count are exact and identical whether computed from the raw
-- table or merged from the materialized-view aggregate states (no t-digest
-- approximation error to reason about).
INSERT INTO job_runs (job_name, run_time, run_length, run_status, run_info, response_latency)
SELECT 'jobA', toDateTime(1751328000) + INTERVAL number HOUR, 100, 'Deployed', '', 100
FROM numbers(2160);

INSERT INTO job_runs (job_name, run_time, run_length, run_status, run_info, response_latency)
SELECT 'jobB', toDateTime(1751328000) + INTERVAL number HOUR, 200, 'Deployed', '', 200
FROM numbers(2160);

-- Non-Deployed rows for jobA: present in the raw table, excluded from the MVs.
INSERT INTO job_runs (job_name, run_time, run_length, run_status, run_info, response_latency)
SELECT 'jobA', toDateTime(1751328000) + INTERVAL number HOUR, 999, 'Failed', '', 999
FROM numbers(2160);

INSERT INTO api_errors (job_name, run_time, error_type, error_description, error_hash, response_latency)
SELECT 'jobA', toDateTime(1751328000) + INTERVAL number HOUR, 'E', 'desc', 'hashX', 50
FROM numbers(2160);

-- One cron row per hour for the first day of the window.
INSERT INTO cron (source, timestamp, colo, coloid, machine)
SELECT 'cronA', toDateTime(1751328000) + INTERVAL number HOUR, 'EWR', 12, 3
FROM numbers(24);
