-- AggregatingMergeTree rollups, ported verbatim from data.txt. Created after the
-- seed so POPULATE backfills the aggregate states from the seeded raw rows. The
-- job_runs MVs bake in `run_status = 'Deployed'`, so the 'Failed' seed rows are
-- absent here — exactly the divergence the proxy's eligibility guard protects.
CREATE MATERIALIZED VIEW job_runs_30m
ENGINE = AggregatingMergeTree
ORDER BY (job_name, average_time)
POPULATE
AS SELECT
    job_name,
    average_time,
    minState(run_length) as min_run_length,
    maxState(run_length) as max_run_length,
    avgState(run_length) as avg_run_length,
    quantilesBFloat16State(0.5, 0.9, 0.99)(run_length) as quan_run_length,
    minState(response_latency) as min_response_latency,
    maxState(response_latency) as max_response_latency,
    avgState(response_latency) as avg_response_latency,
    quantilesBFloat16State(0.5, 0.9, 0.99)(response_latency) as quan_response_latency
FROM job_runs
where run_status = 'Deployed'
GROUP BY job_name, toStartOfInterval(run_time, INTERVAL 30 minute) as average_time;

CREATE MATERIALIZED VIEW job_runs_12h
ENGINE = AggregatingMergeTree
ORDER BY (job_name, average_time)
POPULATE
AS SELECT
    job_name,
    average_time,
    minState(run_length) as min_run_length,
    maxState(run_length) as max_run_length,
    avgState(run_length) as avg_run_length,
    quantilesBFloat16State(0.5, 0.9, 0.99)(run_length) as quan_run_length,
    minState(response_latency) as min_response_latency,
    maxState(response_latency) as max_response_latency,
    avgState(response_latency) as avg_response_latency,
    quantilesBFloat16State(0.5, 0.9, 0.99)(response_latency) as quan_response_latency
FROM job_runs
where run_status = 'Deployed'
GROUP BY job_name, toStartOfInterval(run_time, INTERVAL 12 hour) as average_time;
