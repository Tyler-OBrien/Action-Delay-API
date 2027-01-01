# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Project Does

Action-Delay-API monitors propagation delay of Cloudflare and Bunny CDN configuration changes. It triggers updates via the provider APIs (DNS records, Workers, WAF rules, etc.) then polls edge locations via distributed worker agents to measure how long before those changes are visible globally.

## Solution Structure

The solution (`Action-Delay-API.sln`) contains these projects:

- **Action-Delay-API-Core** — .NET 11 Worker Service. Core orchestration: schedules jobs, makes API calls to trigger changes, coordinates polling across locations, and writes results to Postgres and ClickHouse.
- **Action-Delay-API** — REST API in Go (its own Go module, see its README): metrics and status for the website, live updates (server-sent events at `/v2/live`), and the addresses that take in results. `/v2/locations` also attaches each location's live verdict (`roster`) from the roster health check service (`Action-Delay-API-HealthChecks-v2`), from the first address in `LocationRosterURLs` that answers. The old ASP.NET Core API is still in the same folder but no server runs it; it goes once the Go one has run for a week without problems.
- **Action-Delay-API-Worker** — Lightweight Go worker (its own Go module, see its CLAUDE.md) deployed at each edge location. Listens for NATS requests from Core to perform HTTP/DNS checks from that location's vantage point.
- **Action-Delay-API-Core-Tests** — xUnit tests for Core using Moq and in-memory EF Core.
- **Action-Delay-API-ClickHouse-Proxy** — adp-proxy, a Go service (its own module, see its README) in front of ClickHouse on each main server. Picks the point width and the prepared table for a time range. Two sides: read-only GraphQL for the website, the only path nginx passes on, and SQL for Grafana on the same server. A new table for charts is a family in its `config.yaml`.
- **Action-Delay-API-Clickhouse-Worker** — the old .NET sync worker, replaced by `clickhouse-sync` in `Action-Delay-API-Go-Services`.
- **scripts/** — Cloudflare Workers and related JS/TS scripts used by the system. `scripts/postgres-replication` keeps the Postgres copies in NL and Singapore (logical replication, replaced Action-Delay-API-Sync): a new column goes on Singapore, then NL, then US.

## Build and Run Commands

```bash
# Build entire solution
dotnet build Action-Delay-API.sln

# Build a specific project
dotnet build Action-Delay-API-Core/Action-Delay-API-Core.csproj

# Run Core (from solution root)
dotnet run --project Action-Delay-API-Core/Action-Delay-API-Core.csproj

# Run all tests
dotnet test Action-Delay-API-Core-Tests/Action-Delay-API-Core-Tests.csproj

# Run a specific test class
dotnet test Action-Delay-API-Core-Tests/Action-Delay-API-Core-Tests.csproj --filter "ClassName=BaseJobTests"

# Run a specific test method
dotnet test Action-Delay-API-Core-Tests/Action-Delay-API-Core-Tests.csproj --filter "FullyQualifiedName~BaseRun_Success_CreatesJobData"

# Add EF Core migration (run from Core project directory)
dotnet ef migrations add <MigrationName> --project Action-Delay-API-Core.csproj --context ActionDelayDatabaseContext

# Apply migrations
dotnet ef database update --project Action-Delay-API-Core.csproj --context ActionDelayDatabaseContext
```

The solution targets `net11.0` (SDK 11.0.101 or later, pinned in `global.json` with `rollForward: latestFeature`). The runtime ships inside the published files, so a .NET security release only reaches the hosts with a rebuild and redeploy. Use `dotnet-ef` 11 for migrations; the project has two DbContexts, hence `--context`.

Release builds of Core (and the old .NET REST API) publish a single self-contained `linux-x64` file (`PublishSingleFile`): hosts run just that binary with no .NET installed, so copy the file, not a folder of DLLs. Debug builds are portable. Release builds only take the packages in `packages.release.lock.json`; after a package change,
`dotnet restore Action-Delay-API-Core -p:Configuration=Release` writes it anew.

Core, the worker and the REST API tell systemd or Podman when they work (`NOTIFY_SOCKET`; `Helpers/Ready.cs` and the `ready` packages), so an
update that never gets there can go back by itself. In a container, Core logs only to the console.

## Core Architecture

### Job System

All monitoring logic lives in `Jobs/`. The class hierarchy is:

1. **`BaseJob`** — Abstract base. Handles DB init (creates `JobData` row), run lifecycle (status tracking: Pending → Deployed/Errored/API_Error), ClickHouse result insertion, and Sentry tracing. Subclasses implement `RunAction()`.

   Status constants defined here:
   ```csharp
   public const string STATUS_UNDEPLOYED = "Undeployed";
   public const string STATUS_DEPLOYED   = "Deployed";
   public const string STATUS_PENDING    = "Pending";
   public const string STATUS_ERRORED    = "Errored";
   public const string STATUS_API_ERROR  = "API_Error";
   ```

2. **`BasePropagationJob : BaseJob`** — For jobs that measure propagation delay. Extends the lifecycle: runs `RunAction()` to trigger the change, pre-warms all locations, then fans out `RunLocation()` calls across all configured edge locations concurrently. Tracks per-location status in `JobDataLocation` DB rows.

   **Completion rule:** job is marked `STATUS_DEPLOYED` as soon as ≥80% of locations return success (run length = that success). If that never happens, the decision waits until every location has finished: ≥75% succeeded → `STATUS_DEPLOYED` (run length = the last success), otherwise `STATUS_ERRORED`. Once ≥80% of locations have *finished* (success or not), the rest are cancelled after `CancelAfterIfHalfDone` (default: 5 minutes).

   Key virtual properties to override:
   ```csharp
   virtual TimeSpan CancelAfterIfHalfDone { get; } = TimeSpan.FromMinutes(5);
   virtual TimeSpan RepeatActionAfter { get; }      = TimeSpan.FromMinutes(10);
   virtual TimeSpan CalculateBackoff(double totalWaitSeconds); // adaptive polling delay
   ```
   `RepeatActionAfter` controls how often `RunRepeatableAction()` re-fires the API call in the background while locations are still polling.

3. **Concrete Jobs** — Each implements either `BaseJob` (for analytics/performance jobs) or `BasePropagationJob` (for propagation delay jobs):
   - `PropagationJobs/`: WorkerDelayJob, DNSDelayJob, WfPDelayJob, CacheDelayJob, CustomRuleUpdateDelayJob, PageRuleDelayJob, CFForSaaSCustomHostnameJob, etc.
   - `PropagationJobs/Bunny/`: Bunny-specific propagation jobs
   - `PropagationJobs/Google/`, `PropagationJobs/AWS/`, `PropagationJobs/Fastly/`, `PropagationJobs/Azure/`, `PropagationJobs/Vercel/`, `PropagationJobs/Vultr/`, `PropagationJobs/GoDaddy/`: these providers bill or limit every probe, so their jobs run every
     `RunEveryMinutes` (default 1, slots aligned to the clock) and AWS polls about once a second. `awswaf` blocks every country and
     then removes the rule, because CloudFront's free plan only takes rules by country or IP
   - `Performance/`: GenericDownloadBaseJob, GenericUploadBaseJob, S3 variants. Downloads can have `HttpType` (3 = HTTP/3, for the tests that end in `-http2-nokeepalive` and `-http3-nokeepalive`). All of them can have `RunEveryMinutes`, for providers that bill or limit requests, and `StartSecond`: the first location asks at that
     second and the others follow one second apart, instead of all within a moment. For the AWS account's limit of 10 Lambda copies at once (`scripts/perf/dbs/aws`), the small Azure app, and databases that answer one request after the other (Turso, and D1's expensive query took twice as long with six at once)
   - `SimpleJob/`: CertificateDelayJob, LogpushDelayJob, WorkerAnalyticsJob, QueueDelayJob (one message through Cloudflare Queues, Worker in `scripts/queue-delay`), AWSQueueDelayJob (the same through SQS, function in `scripts/queue-delay-aws`) and FastlyLogDelayJob (one request's log line, service in `scripts/fastly-log-delay`); the receivers report to the REST API's `/v2/externaljob/Arrivals`, etc.
   - `AI/`: WorkersAIJob

Jobs are auto-discovered via reflection at startup — any class inheriting `BaseJob` with a public constructor is registered and scheduled. Each job declares its own `TargetExecutionSecond` (when within each minute it fires) and `Enabled` flag (typically gated by presence of config).

### `Worker.cs` — Scheduler

The `Worker` BackgroundService loops every 1 second, checks each job's `NextExecutionTime`, and fires jobs as fire-and-forget tasks. Jobs can run concurrently across different job types.

`RunJobAsync()` retries up to 3 times with exponential backoff (`min(500ms × 4^attempt, 5000ms)`, max total 50 seconds). Each retry creates a **fresh DI service scope** to recover from transient EF Core / connection state issues. A run that already recorded its failure (`RunFailureRecorded`, set by `InsertRunFailure` when `RunAction()` throws) is not retried: the next scheduled slot is the retry, so one slot writes one row and makes one API call.

### Queue / Transport

`IQueue` abstracts the transport for sending requests to edge workers:
- **`NATSQueue`** — Uses NATS.Net to publish requests to workers listening at each location. Active when `UsingNATS: true` in config.
- **`HttpQueue`** — Falls back to direct HTTP calls to worker endpoints (used in simpler/dev setups). Does not support DNS queries or status updates.

### Configuration (`LocalConfig`)

All config lives under `"Base"` in `appsettings.json`. Each job type has its own config section (e.g., `DelayJob`, `DNSJob`, `WAFJob`, `PerfConfig`, `AI`). Jobs check their config section's `Enabled` flag to self-disable. The `Locations` array defines the edge locations to poll; each location can be disabled individually.

`ProviderStandIn` is for tests only: every request to a provider goes to that address instead, with the real host in `X-Stand-In-For`
(`Helpers/StandInHandler.cs`), so a test can't touch a real account.

### Data Storage

- **PostgreSQL** (via EF Core + Npgsql): Stores `JobData` (per-job run status/timing) and `JobDataLocation` (per-location run status). Migrations are in `Migrations/`.
- **ClickHouse**: Time-series storage for historical run data. `ClickHouseService` is split into partial classes: `.Insert.cs`, `.QuickAnalytics.cs`, `.SmartAnalytics.cs`, `.CompatAnalytics.cs`, `.Sync.cs`. In production nothing writes to it directly: with `ClickhouseOnlyThroughNATS`, Core and the REST API publish rows to NATS JetStream and `clickhouse-sync` (`Action-Delay-API-Go-Services`) inserts them on each server, so a restart of ClickHouse loses nothing. Without it Core writes to ClickHouse itself, and with `SendClickhouseResultsToNATS` publishes a copy. Each program has a login of its own with limits for each question (`scripts/clickhouse/logins.sql`); `default` is only for work on the server itself. The servers' own settings are in `scripts/clickhouse`: pieces are merged 20 at a time, because one at a time rewrote the large ones all day.

#### Saving to Postgres

`BasePropagationJob` keeps `JobData` and `JobDataLocation` as **untracked in-memory objects** (fetched with `AsNoTracking()`) to avoid EF ChangeTracker conflicts when many location tasks update state concurrently. `TrySave()` uses a `SemaphoreSlim(1)` to serialize DB saves: it re-fetches the tracked entity, copies the in-memory state onto it, then calls `SaveChangesAsync()`.

While a run is going, call `SaveProgress()`, never `TrySave()`: it saves in the background, at most once a second per job. The end of a run is always saved with `TrySave(true)`; a progress save still planned at that point is skipped, so it can't overwrite the result.

Performance and AI jobs load their rows once per run with `StoredRows` (`Jobs/StoredRows.cs`) and look them up by name. Don't search the DbContext's tracked rows per result: EF compares every tracked row on each search, which was most of the performance tests' processor time.

Sentry's database steps are off (`DisableDiagnosticSourceIntegration` in `Program.cs`), because they took about a third of Core's processor time.

### API Brokers

`Broker/` contains typed HTTP clients for external APIs:
- `CloudflareAPIBroker` — split into partial files per API area (DNS, Workers, WAF, SSL, WfP, PageRules, PurgeCache, CustomHostnames, GraphQLAnalytics, AI)
- `BunnyAPIBroker` — Bunny CDN APIs (DNS, EdgeRules, EdgeScripts, StorageZone)
- `GoogleCloudAPIBroker` / `GoogleComputeAPIBroker` — Cloud DNS; load balancer, Cloud Armor, Cloud CDN purges
- `AWSAPIBroker` — Route 53, S3, CloudFront purges and functions, WAF. Signs requests itself (`AWSRequestSigner`), no AWS SDK
- `AzureAPIBroker` — Azure DNS; purges and firewall rules of one small Front Door (`scripts/azure-delay`, $35/month plus requests). Signs in on every run with an identity that can only change those
- `VercelAPIBroker` — Vercel DNS; cache purges and firewall rules of one small test project (`scripts/vercel-delay`). The free plan pauses the account past 1 million requests a month
- `VultrAPIBroker` — Vultr DNS, over IPv4 because the key only works from listed addresses
- `GoDaddyAPIBroker` — GoDaddy DNS, one call per run because an account gets 20,000 a month. The token lasts a year at most
- `FastlyBroker` — purges by URL (Fastly takes these without a token), and changes two small services (`scripts/fastly-delay`): a new version with one line changed, and a dictionary value. Fastly keeps every version for good
- `ColoDataBroker` — fetches Cloudflare PoP/colo metadata

### Adding a New Propagation Job

1. Create a class in `Jobs/PropagationJobs/` inheriting `BasePropagationJob`.
2. Implement the abstract members: `Name`, `InternalName`, `JobType`, `JobDescription`, `TargetExecutionSecond`, `Enabled`, `RunAction()`, `RunRepeatableAction()`, `PreWarmRunLocation()`, `RunLocation()`, `HandleCompletion()`.
3. Add any required config properties to `LocalConfig` and `appsettings.json`.
4. The job is auto-registered at startup — no additional DI registration needed.
5. `RunLocation()` return values:
   - Change visible: `new RunLocationResult(true, reason, resultUtc, responseMs, coloId)`
   - Not yet visible: `new RunLocationResult(false, reason, resultUtc, responseMs, coloId)`
   - Error occurred: `new RunLocationResult(exception: errorString, responseMs, coloId)` — sets `Errored = true` on the location

### Tests

Tests live in `Action-Delay-API-Core-Tests/Jobs/`. Key patterns:
- Each test creates a **unique in-memory DB**: `UseInMemoryDatabase($"TestDb_{Guid.NewGuid()}")`
- External dependencies (ClickHouse, IQueue, brokers) are mocked with Moq
- Test classes implement `IDisposable` to dispose the DB context after each test
- `BaseJobTests` covers `BaseJob.BaseRun()` success and error paths + `TrySave()`
- `BasePropagationJobTests` covers full location fan-out, partial failure, and `CalculateBackoff` values
