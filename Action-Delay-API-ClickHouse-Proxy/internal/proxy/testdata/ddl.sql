-- Raw tables, ported from
-- Action-Delay-API-Core/Models/Database/Clickhouse/data.txt. Applied first; the
-- materialized views in mv.sql POPULATE from these after seeding.
CREATE TABLE job_runs
(
    `job_name` LowCardinality(String),
    `run_time` DateTime CODEC(Delta, ZSTD),
    `run_length` UInt64,
    `run_status` LowCardinality(String),
    `run_info` LowCardinality(String),
    `response_latency` UInt32
)
ENGINE = MergeTree
PRIMARY KEY (run_time, job_name)
PARTITION BY toYYYYMM(run_time)
ORDER BY (run_time, job_name);

CREATE TABLE api_errors
(
    `job_name` LowCardinality(String),
    `run_time` DateTime CODEC(Delta, ZSTD),
    `error_type` LowCardinality(String),
    `error_description` LowCardinality(String),
    `error_hash` LowCardinality(String),
    `response_latency` UInt32
)
ENGINE = MergeTree
PRIMARY KEY (run_time, error_hash)
PARTITION BY toYYYYMM(run_time)
ORDER BY (run_time, error_hash);

-- A generic-table target, so the GraphQL `table` query is exercised against a
-- real table rather than only its error path. Ported from
-- Action-Delay-API-Core/Models/Database/Clickhouse/DynamicTablesEtc.txt.
CREATE TABLE cron
(
    `source` LowCardinality(String),
    `timestamp` DateTime CODEC(Delta(4), ZSTD(1)),
    `colo` LowCardinality(String),
    `coloid` UInt32,
    `machine` Int32
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(timestamp)
PRIMARY KEY (timestamp, source)
ORDER BY (timestamp, source);
