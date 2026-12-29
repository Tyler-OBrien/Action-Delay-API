SELECT job_name, run_length FROM job_runs WHERE run_time >= toDateTime(1751328000) AND run_time <= toDateTime(1759104000) AND run_status = 'Deployed' ORDER BY run_time LIMIT 100
