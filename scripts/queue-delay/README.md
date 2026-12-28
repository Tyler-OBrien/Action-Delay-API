# Queue delay test

The Worker behind Core's `queue` job: how long does a message sent to Cloudflare Queues take to reach its consumer?

- `POST /send?id=` puts a message with that id on the queue and answers when it did. It needs Core's key in the `apikey` header.
- The same Worker is the queue's consumer. It reports when each message arrived to our REST API (`/v2/externaljob/Arrivals`), which notes it in Postgres, where Core reads it.

The Worker takes both times itself, so neither the report nor how often Core looks changes the result. It keeps nothing.

## Set up

```bash
pnpm install
pnpm exec wrangler queues create action-delay-api-queue-delay
pnpm exec wrangler deploy
pnpm exec wrangler secret put API_KEY
pnpm exec wrangler secret put ARRIVALS_KEY   # the API's ArrivalsAPIKey setting
```

The route needs a proxied DNS record for its name (AAAA `100::`), and `ARRIVALS_URL` in `wrangler.toml` the address of the API. In Core's settings:

```json
"QueueDelayJob": { "Enabled": true, "Endpoint": "https://queue-delay.example.com", "API_Key": "..." }
```

## What it shows

Measured by hand in December 2026, about 250 messages:

- One message a minute takes anything from 0.3 to 5.3 seconds. Sent at the same second each minute, the time climbs by a third of a second per run and then starts over, so a quiet queue seems to look for new messages about every 5 seconds. That is why Core waits a random 0 to 5 seconds before it sends.
- With a message every 0.7 seconds most arrive within 0.1 to 0.6 seconds, but now and then everything sent in the last few seconds arrives at once.
- `max_batch_timeout` 0 or 5 makes no clear difference, since a batch here is one message.
- Messages sent from Europe are not slower than those sent from the US. The consumer runs in the US for both.
