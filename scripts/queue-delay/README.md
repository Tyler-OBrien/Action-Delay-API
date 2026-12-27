# Queue delay test

The Worker behind Core's `queue` job: how long does a message sent to Cloudflare Queues take to reach its consumer?

- `POST /send` puts one message on the queue and answers with its id.
- The same Worker is the queue's consumer. It writes down when each message arrived, in a D1 database.
- `GET /result?id=` says whether that message has arrived, and when it was sent and received.

Both need Core's key in the `apikey` header. The Worker takes both times itself, so how often Core asks doesn't change the result.

## Set up

```bash
pnpm install
pnpm exec wrangler queues create action-delay-api-queue-delay
pnpm exec wrangler d1 create action-delay-api-queue-delay --location enam   # put its id in wrangler.toml
pnpm exec wrangler d1 execute action-delay-api-queue-delay --remote --file schema.sql
pnpm exec wrangler deploy
pnpm exec wrangler secret put API_KEY
```

The route needs a proxied DNS record for its name (AAAA `100::`). In Core's settings:

```json
"QueueDelayJob": { "Enabled": true, "Endpoint": "https://queue-delay.example.com", "API_Key": "..." }
```

## What it shows

Measured by hand in December 2026, about 250 messages:

- One message a minute takes anything from 0.3 to 5.3 seconds. Sent at the same second each minute, the time climbs by a third of a second per run and then starts over, so a quiet queue seems to look for new messages about every 5 seconds. That is why Core waits a random 0 to 5 seconds before it sends.
- With a message every 0.7 seconds most arrive within 0.1 to 0.6 seconds, but now and then everything sent in the last few seconds arrives at once.
- `max_batch_timeout` 0 or 5 makes no clear difference, since a batch here is one message.
- Messages sent from Europe are not slower than those sent from the US. The consumer runs in the US for both.

Rows are deleted after 30 days.
