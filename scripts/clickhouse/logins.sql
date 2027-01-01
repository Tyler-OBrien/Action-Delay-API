-- A login for each program, with only the rights it needs. The limits hold for each question, not for
-- a login's questions together. `default` is only for work on the server itself.
--
-- <name> stands for that login's password. Leave out the logins that a server doesn't use.
-- readonly = 2 means: change nothing, but send narrower limits with a question.

-- The chart service, for the website. Its largest charts need about 620 MB. It sends its own time limits.
-- The last two settings: if all of ClickHouse's memory is used, its questions are the first to stop, at once, so that
-- everybody else's go on. It asks them again.
CREATE USER OR REPLACE adp_proxy IDENTIFIED WITH sha256_password BY '<adp_proxy>' HOST LOCAL
    SETTINGS readonly = 2, max_memory_usage = 1500000000, max_execution_time = 30, cancel_http_readonly_queries_on_client_close = 1,
    memory_overcommit_ratio_denominator = 1000000, memory_usage_overcommit_max_wait_microseconds = 0;
GRANT SELECT ON default.* TO adp_proxy;

-- The REST API. It sends a limit of 20 seconds, because nginx waits no longer. The most it needed was 280 MB.
CREATE USER OR REPLACE api IDENTIFIED WITH sha256_password BY '<api>' HOST LOCAL
    SETTINGS readonly = 2, max_memory_usage = 1000000000, max_execution_time = 20, cancel_http_readonly_queries_on_client_close = 1;
GRANT SELECT ON default.* TO api;

-- Dashboards and alerts. Without the last setting a question goes on after its dashboard is closed.
CREATE USER OR REPLACE grafana IDENTIFIED WITH sha256_password BY '<grafana>' HOST LOCAL
    SETTINGS readonly = 2, max_memory_usage = 1500000000, max_execution_time = 60, cancel_http_readonly_queries_on_client_close = 1;
GRANT SELECT ON default.* TO grafana;

-- The two monitoring services and the status page: small questions about the newest rows.
CREATE USER OR REPLACE incident_monitoring IDENTIFIED WITH sha256_password BY '<incident_monitoring>' HOST LOCAL
    SETTINGS readonly = 2, max_memory_usage = 500000000, max_execution_time = 30, cancel_http_readonly_queries_on_client_close = 1;
GRANT SELECT ON default.* TO incident_monitoring;
CREATE USER OR REPLACE internal_monitoring IDENTIFIED WITH sha256_password BY '<internal_monitoring>' HOST LOCAL
    SETTINGS readonly = 2, max_memory_usage = 500000000, max_execution_time = 30, cancel_http_readonly_queries_on_client_close = 1;
GRANT SELECT ON default.* TO internal_monitoring;
CREATE USER OR REPLACE adp_status IDENTIFIED WITH sha256_password BY '<adp_status>' HOST LOCAL
    SETTINGS readonly = 2, max_memory_usage = 500000000, max_execution_time = 30, cancel_http_readonly_queries_on_client_close = 1;
GRANT SELECT ON default.* TO adp_status;

-- adp-rollout compares the results before and after a new worker version.
CREATE USER OR REPLACE adp_rollout IDENTIFIED WITH sha256_password BY '<adp_rollout>' HOST LOCAL
    SETTINGS readonly = 2, max_memory_usage = 1500000000, max_execution_time = 60, cancel_http_readonly_queries_on_client_close = 1;
GRANT SELECT ON default.* TO adp_rollout;

-- clickhouse-sync, the only program that writes. It sends a batch again until it is stored, so its limits
-- are far above what a batch needs (5,000 rows), and the time is longer than it waits for an answer.
-- It has to read as well: the summary views read the new rows with the rights of whoever adds them.
-- Denominator 0: never stopped to free memory for others.
CREATE USER OR REPLACE clickhouse_sync IDENTIFIED WITH sha256_password BY '<clickhouse_sync>' HOST LOCAL
    SETTINGS max_memory_usage = 2000000000, max_execution_time = 120, memory_overcommit_ratio_denominator = 0;
GRANT SELECT, INSERT ON default.* TO clickhouse_sync;
