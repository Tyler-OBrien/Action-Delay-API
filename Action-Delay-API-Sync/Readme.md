Not in use since 2026-12-26: Postgres' own replication does this now, see `scripts/postgres-replication`.

Action-Delay-API-Sync leverages EF Core to sync Postgres to read-only replicas (currently, just one in AMS and one in SIN, pulling from PDX)