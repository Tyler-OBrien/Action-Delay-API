# Fastly log delay test

The Fastly service behind Core's `fastlylogs` job: how long does the log line of a request take to reach us?

1. Core requests a page with an id in its address (`/?id=...&attempt=1`). The service answers by itself, there is no server behind it.
2. Fastly writes a log line with that id and posts it, with its next batch, to our REST API (`/v2/externaljob/Arrivals`), which notes the time in Postgres. Core finds it there.

Both times come from the clock of the server that Core and the API run on. Fastly doesn't promise to deliver every line: if one
hasn't come after 10 minutes, Core asks for another page with the same id, and if only that line arrives, the run counts as failed.

## Set up

One key does everything: Core shows it to Fastly, and Fastly shows it to the API (its `ArrivalsAPIKey` setting).

```bash
A="--service-id=... --version=latest"
fastly service create --name=action-delay-api-log-delay
fastly service domain create $A --name=<name>.global.ssl.fastly.net
fastly service dictionary create $A --name=keys --write-only
fastly service dictionary-entry create --service-id=... --dictionary-id=... --key=core --value="$KEY"
fastly service vcl snippet create $A --name=recv --type=recv --content=recv.vcl
fastly service vcl snippet create $A --name=error --type=error --content=error.vcl
fastly service vcl condition create $A --name=answered --type=RESPONSE --priority=10 --statement='resp.status == 200'
fastly service logging https create $A --name=arrivals --url=https://api.example.com/v2/externaljob/Arrivals \
  --header-name=APIKEY --header-value="$KEY" --content-type=application/json --json-format=1 --message-type=blank \
  --period=1 --format="$(cat log-format.json)" --response-condition=answered
fastly service version activate $A
```

A new service answers after about half a minute but sends its first log lines only after about five, and a changed setting takes as long
to reach every server. `fastly service logging debug` shows errors. In Core's settings:

```json
"FastlyLogDelayJob": { "Enabled": true, "Endpoint": "https://<name>.global.ssl.fastly.net", "API_Key": "..." }
```

## What it shows

Measured by hand in December 2026 from the US server: with Fastly's default of sending logs every 5 seconds (`--period`), a line
takes about 5.2 seconds almost every time, so that is nearly all waiting. With 1 second it takes about 1.2 seconds, now and then 3 to 6.
