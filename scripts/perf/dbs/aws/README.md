# AWS databases

Two Lambda functions that each read one small row, for the `aws-dynamodb-enam-lambda` and `aws-dsql-enam-lambda` performance tests. Function and database are both in us-east-1. The time of the read itself is in the `x-adp-dur` header.

Each function has a public address (`AuthType NONE`), so it answers only requests with Core's key in the `APIKEY` header. It knows just the SHA-256 of that key.

## Set up

`pnpm install && pnpm build` makes `dist/dynamodb.zip` and `dist/dsql.zip`. Both functions: Node.js 24, arm64, 256 MB, 10 seconds, handler `dynamodb.handler` or `dsql.handler`, and `APIKEY_SHA256` in their settings. Give each its own role, with the right to write to its own log group and:

| | DynamoDB | Aurora DSQL |
|---|---|---|
| Permission | `dynamodb:GetItem` on the one table | `dsql:DbConnect` on the one cluster |
| Settings | `TABLE` | `PGHOST` (the cluster's address), `PGUSER=perf_reader` |

DynamoDB: an on-demand table with the text key `id`, and one item with `id` "1" and a text `value`. Cap its throughput (25 reads and 5 writes a second) so a mistake can't get expensive.

DSQL, as `admin`:

```sql
CREATE TABLE read_test (key int PRIMARY KEY, value text NOT NULL);
INSERT INTO read_test VALUES (1, 'Hello from the database, this is one row.');
CREATE ROLE perf_reader WITH LOGIN;
GRANT SELECT ON read_test TO perf_reader;
AWS IAM GRANT perf_reader TO 'arn:aws:iam::<account>:role/<role of the function>';
```

## In Core's settings

A new AWS account runs at most 10 copies of its functions at the same time, for all functions together, and refuses the rest. Core sends one test's requests within a moment, and tests with similar names right after each other. So give these tests a `StartSecond` of their own, away from `aws-lambda-uncached-hello-world`: DynamoDB has 20, DSQL has 40. From there Core asks one location per second. The warm-up asks for the same address, which opens the database connection before the request that counts.

## Costs

With six locations every minute: DynamoDB a few cents a month, Lambda within its free million requests, and DSQL within its free 100,000 units (one read is about 0.04).
