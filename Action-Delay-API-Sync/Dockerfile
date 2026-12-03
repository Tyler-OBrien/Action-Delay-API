# Action-Delay-API-Sync — Postgres/NATS sync worker (Sdk.Worker, references Core).
# Build context = repo root.  docker build -f Action-Delay-API-Sync/Dockerfile -t sync .
# SelfContained=true + RID linux-x64 → self-contained on runtime-deps (+ fontconfig via Core).

FROM mcr.microsoft.com/dotnet/sdk:11.0 AS build
WORKDIR /src
COPY . .
RUN dotnet publish "Action-Delay-API-Sync/Action-Delay-API-Sync.csproj" \
      -c Release -o /app/publish

FROM mcr.microsoft.com/dotnet/runtime-deps:11.0 AS final
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends libfontconfig1 \
    && rm -rf /var/lib/apt/lists/*
COPY --from=build /app/publish .
ENTRYPOINT ["./Action-Delay-API-Sync"]
