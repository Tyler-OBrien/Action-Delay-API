# Queue delay test at AWS

The Lambda function behind Core's `awsqueue` job: how long does a message sent to SQS take to reach the function it calls? It answers like the Worker in `scripts/queue-delay`, so Core uses the same code for both.

- `POST /send` puts one message on the queue and answers with its id.
- The queue calls the same function, which writes down when each message arrived, in a DynamoDB table.
- `GET /result?id=` says whether that message has arrived, and when it was sent and received.

Both need Core's key in the `apikey` header; the function only knows its SHA-256. The function takes both times itself, so how often Core asks doesn't change the result.

## Set up

`pnpm install && pnpm build` makes `dist/index.zip`. Everything is in us-east-1:

- **Queue:** a standard one, visibility timeout 60 seconds, messages kept for an hour, long polling (20 seconds).
- **Table:** on demand, text key `id`, deletes rows by `expires`. Cap its throughput (25 reads and 5 writes a second) so a mistake can't get expensive.
- **Function:** Node.js 24, arm64, 256 MB, 10 seconds, handler `index.handler`, with `QUEUE_URL`, `TABLE` and `APIKEY_SHA256` in its settings, a public address (`AuthType NONE`), and the queue as its trigger (one message per call, no batch window).
- **Role:** may write to its own log group, and on that one queue `sqs:SendMessage`, `sqs:ReceiveMessage`, `sqs:DeleteMessage` and `sqs:GetQueueAttributes`, and on that one table `dynamodb:PutItem` and `dynamodb:GetItem`.

In Core's settings:

```json
"AWSQueueDelayJob": { "Enabled": true, "Endpoint": "https://<id>.lambda-url.us-east-1.on.aws", "API_Key": "..." }
```

Without a slash at the end. The job runs at second 50, away from the other tests that use the account's 10 Lambda copies.

## Costs

Lambda asks the queue for messages all day, about 650,000 requests a month, and the messages themselves add about 90,000. That is within the million SQS requests AWS gives away each month. The function calls and the table add a few cents.
