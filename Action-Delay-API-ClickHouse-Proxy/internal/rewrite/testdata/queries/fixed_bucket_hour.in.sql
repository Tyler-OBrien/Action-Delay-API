SELECT toStartOfHour(run_time) AS t, avg(run_length) AS a FROM job_runs WHERE run_time >= toDateTime(1751328000) AND run_time <= toDateTime(1759104000) AND run_status = 'Deployed' GROUP BY t
