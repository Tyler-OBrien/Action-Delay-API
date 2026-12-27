# Lambda in Go

"Hello World" in Go, for the `aws-lambda-uncached-hello-world-go` performance test. The other Lambda test, `aws-lambda-uncached-hello-world`, is the same in .NET (ASP.NET Core). Both have the same size (256 MB, arm64) and region (us-east-1), so the difference is the language and its runtime.

Compared from one server in December 2026, 120 requests each in turn: Go took 77 ms and .NET 85 ms, of which about 70 ms is the distance.

## Set up

`make build` makes `dist/function.zip`. Runtime `provided.al2023`, handler `bootstrap`, 10 seconds, and `APIKEY_SHA256` (the SHA-256 of Core's key) in its settings: it has a public address, so it answers only requests with that key in the `APIKEY` header. Its role may only write to its own log group.

In Core's settings it has a `StartSecond` of its own (30), because the AWS account runs at most 10 copies of its functions at once. See `../dbs/aws`.
