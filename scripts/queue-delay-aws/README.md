# Queue delay test at AWS

The Lambda function behind Core's `awsqueue` job: how long does a message sent to SQS take to reach the function it calls? It works like the Worker in `scripts/queue-delay`, so Core uses the same code for both.

- `POST /send?id=` puts a message with that id on the queue and answers when it did. It needs Core's key in the `apikey` header; the function only knows its SHA-256.
- The queue calls the same function, which reports when each message arrived to our REST API (`/v2/externaljob/Arrivals`), where Core finds it.

The function takes both times itself, so neither the report nor how often Core looks changes the result. It keeps nothing.

## Set up

`pnpm install && pnpm build` makes `dist/index.zip`. Everything is in us-east-1:

- **Queue:** a standard one, visibility timeout 60 seconds, messages kept for an hour, long polling (20 seconds).
- **Function:** Node.js 24, arm64, 256 MB, 10 seconds, handler `index.handler`, with `QUEUE_URL`, `APIKEY_SHA256`, `ARRIVALS_URL` and `ARRIVALS_KEY` (the API's `ArrivalsAPIKey` setting) in its settings, a public address (`AuthType NONE`), and the queue as its trigger (one message per call, no batch window).
- **Role:** may write to its own log group, and on that one queue `sqs:SendMessage`, `sqs:ReceiveMessage`, `sqs:DeleteMessage` and `sqs:GetQueueAttributes`.

In Core's settings:

```json
"AWSQueueDelayJob": { "Enabled": true, "Endpoint": "https://<id>.lambda-url.us-east-1.on.aws", "API_Key": "..." }
```

Without a slash at the end. The job runs at second 50, away from the other tests that use the account's 10 Lambda copies.

## Costs

Lambda asks the queue for messages all day, about 650,000 requests a month, and the messages themselves add about 90,000. That is within the million SQS requests AWS gives away each month. The function calls add next to nothing.
