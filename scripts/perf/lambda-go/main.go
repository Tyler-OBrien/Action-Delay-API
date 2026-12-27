// The Go "Hello World" on AWS Lambda, for the aws-lambda-uncached-hello-world-go performance test.
package main

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"net/http"
	"os"

	"github.com/aws/aws-lambda-go/events"
	"github.com/aws/aws-lambda-go/lambda"
)

type (
	request  = events.LambdaFunctionURLRequest
	response = events.LambdaFunctionURLResponse
)

// handler answers only requests with Core's key, of which it knows just the SHA-256.
func handler(allowed []byte) func(context.Context, request) (response, error) {
	return func(_ context.Context, r request) (response, error) {
		key := sha256.Sum256([]byte(r.Headers["apikey"]))
		if subtle.ConstantTimeCompare(key[:], allowed) != 1 {
			return response{StatusCode: http.StatusForbidden, Body: "Bad Human"}, nil
		}
		return response{StatusCode: http.StatusOK, Headers: map[string]string{"content-type": "text/plain; charset=utf-8"}, Body: "Hello World"}, nil
	}
}

func main() {
	// A missing or broken key leaves this empty, which matches nothing
	allowed, _ := hex.DecodeString(os.Getenv("APIKEY_SHA256"))
	lambda.Start(handler(allowed))
}
