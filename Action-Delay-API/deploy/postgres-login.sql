-- The API's own Postgres login. It reads seven tables and writes two, and can do nothing else, so
-- somebody who gets hold of it can't run programs on the server or read other tables.
-- Run it as the superuser on each server; running it again changes nothing. Then set a password
-- with \password action_delay_api and put it in PostgresConnectionString.
-- A new table the API reads needs a line here.
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'action_delay_api') THEN
        CREATE ROLE action_delay_api LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION CONNECTION LIMIT 60;
    END IF;
END $$;

GRANT SELECT ON "Jobs", "JobLocations", "JobErrors", "JobData", "LocationData", "ColoData", "Incident" TO action_delay_api;
-- SendJobResult: the newest run of a job.
GRANT INSERT, UPDATE ON "Jobs" TO action_delay_api;
-- Arrivals: when the thing a job waits for got there.
GRANT UPDATE ("Metadata", "LastUpdated") ON "JobData" TO action_delay_api;
