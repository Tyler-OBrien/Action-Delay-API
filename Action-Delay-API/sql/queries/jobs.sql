-- name: JobNames :many
SELECT "InternalJobName", "JobName", "JobType" FROM "Jobs" ORDER BY "InternalJobName";

-- name: JobsByType :many
SELECT * FROM "Jobs" WHERE "JobType" = $1 ORDER BY "InternalJobName";

-- name: Job :one
SELECT * FROM "Jobs" WHERE "InternalJobName" = $1;

-- name: CountJobsWithoutAI :one
SELECT count(*) FROM "Jobs" WHERE "JobType" <> 'AI';

-- name: JobLocations :many
SELECT * FROM "JobLocations" WHERE "InternalJobName" = $1 ORDER BY "LocationName";

-- name: JobLocation :one
SELECT * FROM "JobLocations" WHERE "InternalJobName" = $1 AND "LocationName" = $2;

-- name: JobErrors :many
SELECT * FROM "JobErrors" WHERE "ErrorHash" = ANY(@hashes::text[]);

-- name: PurgeText :one
SELECT "Value" FROM "JobData" WHERE "JobName" = $1;

-- SaveArrival notes when the thing a job is waiting for arrived. Core put its id in the job's row
-- with empty metadata, so other ids and second arrivals change nothing.
-- name: SaveArrival :exec
UPDATE "JobData" SET "Metadata" = @arrival::text, "LastUpdated" = now()
WHERE "JobName" = @job_name AND "Value" = @id AND "Metadata" = '';

-- SaveJobResult makes the run the job's current one, and the one before it its last. A job that
-- is new gets a row without a type.
-- name: SaveJobResult :exec
INSERT INTO "Jobs" ("InternalJobName", "JobName", "JobType", "JobDescription",
    "CurrentRunTime", "CurrentRunLengthMs", "CurrentRunStatus", "LastEditDate")
VALUES (@internal_job_name, @job_name, '', '', @run_time::timestamptz, @run_length_ms::bigint, @run_status::text, now() AT TIME ZONE 'utc')
ON CONFLICT ("InternalJobName") DO UPDATE SET
    "LastRunTime"        = "Jobs"."CurrentRunTime",
    "LastRunLengthMs"    = "Jobs"."CurrentRunLengthMs",
    "LastRunStatus"      = "Jobs"."CurrentRunStatus",
    "CurrentRunTime"     = excluded."CurrentRunTime",
    "CurrentRunLengthMs" = excluded."CurrentRunLengthMs",
    "CurrentRunStatus"   = excluded."CurrentRunStatus",
    "LastEditDate"       = excluded."LastEditDate";

-- name: JobStates :many
SELECT "InternalJobName", "JobType", "LastRunTime", "LastRunLengthMs", "LastRunStatus",
    "CurrentRunTime", "CurrentRunLengthMs", "CurrentRunStatus"
FROM "Jobs";
