.PHONY: build build-linux run test test-race test-e2e golden fmt vet lint check

build:
	go build ./...

# Static linux/amd64 binary for the servers.
build-linux:
	CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o bin/adp-proxy .

run:
	go run . -config config.yaml

test:
	go test ./...

test-race:
	go test -race ./...

# Against a real ClickHouse in Docker, which it starts and stops.
test-e2e:
	docker compose -f docker-compose.e2e.yml up -d --wait
	CH_HTTP=http://127.0.0.1:18123 go test -count=1 -tags e2e ./internal/proxy -run E2E -v; r=$$?; \
		docker compose -f docker-compose.e2e.yml down -v; exit $$r

# Writes the expected SQL in internal/rewrite/testdata again. Read the diff before keeping it.
golden:
	go test ./internal/rewrite -run TestRewriteGolden -update

fmt:
	gofmt -w .

vet:
	go vet ./...

lint:
	golangci-lint run ./...

check: fmt vet lint test-race
