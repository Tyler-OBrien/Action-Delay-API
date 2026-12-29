# Action Delay API

When you change a DNS record, a firewall rule or a Worker, the provider's API confirms it at once. That only means the change
was accepted: it still has to reach every data center, and that sometimes takes much longer than usual. This project makes such
changes all day, asks from dozens of places around the world until each one sees the new version, and publishes how long it took.

It also measures the response times of the providers' own services, such as storage, databases, functions and AI models.

| Site | About |
|---|---|
| [delay.chaika.me](https://delay.chaika.me) | Cloudflare, with Workers AI, routing and comparisons |
| [delay.bunny.chaika.me](https://delay.bunny.chaika.me) | Bunny |
| [delay.gcp.chaika.me](https://delay.gcp.chaika.me) | Google Cloud |
| [delay.aws.chaika.me](https://delay.aws.chaika.me) | AWS |
| [delay.azure.chaika.me](https://delay.azure.chaika.me) | Azure |
| [delay.vercel.chaika.me](https://delay.vercel.chaika.me) | Vercel |
| [delay.fastly.chaika.me](https://delay.fastly.chaika.me) | Fastly |

The numbers are free to use through the [REST API](https://delay.cloudflare.chaika.me/swagger).

Background reading: [how Cloudflare rolls out DNS changes](https://blog.cloudflare.com/dns-build-improvement) and
[how Bunny rolls out settings](https://bunny.net/blog/pushing-user-experience-forward-with-realtime-config-propagation/).

## How it works

```
Core ── makes a change ──> provider's API
  │
  ├── asks over NATS ──> Workers in each location ──> provider's edge: is it there yet?
  │
  └── Postgres (latest runs) and ClickHouse (history)
          │                        │
       REST API          ClickHouse proxy (GraphQL)
          └───────── websites ─────┘
```

| Folder | What it is |
|---|---|
| [`Action-Delay-API-Core`](Action-Delay-API-Core) | .NET. Runs the jobs: makes the changes, has the locations check them, stores the results |
| [`Action-Delay-API-Worker`](Action-Delay-API-Worker) | Go. Runs in each location and does the HTTP, DNS and ping requests Core asks for. Knows nothing about jobs |
| [`Action-Delay-API`](Action-Delay-API) | Go. The REST API, live updates for the websites, and where other programs send results |
| [`Action-Delay-API-ClickHouse-Proxy`](Action-Delay-API-ClickHouse-Proxy) | Go. Quick answers over long stretches of history: GraphQL for the websites, SQL for Grafana |
| [`Action-Delay-API-HealthChecks-v2`](Action-Delay-API-HealthChecks-v2) | Go. Which locations are up |
| [`Action-Delay-API-Go-Services`](Action-Delay-API-Go-Services) | Go. Small services beside Core |
| [`website`](website/Action-Delay-API-website) | Astro. All seven sites |
| [`scripts`](scripts) | What the jobs measure (Workers, functions, test pages), database replication, Grafana dashboards |

## Build and test

```sh
dotnet build Action-Delay-API.sln
dotnet test Action-Delay-API-Core-Tests/Action-Delay-API-Core-Tests.csproj
```

Each Go folder is a module of its own: `go test ./...` inside it. The website uses pnpm. Their READMEs have the rest, and
[`CLAUDE.md`](CLAUDE.md) describes how Core works and how to add a job.
