# Action-Delay-API-Sync (removed)

This was a small .NET service that copied Core's Postgres tables from the US server to NL and Singapore every 10 seconds, using EF Core.

It was replaced on 2026-12-26 by Postgres' own logical replication, which needs no program and is well under a second behind instead of about 10. See [`scripts/postgres-replication`](../scripts/postgres-replication/README.md).

The code is in the git history. The last commit that has it is `48aa6ed`:

    git show 48aa6ed:Action-Delay-API-Sync/Worker.cs
