.PHONY: build build-linux test test-race fmt vet check clean

MODULE := action-delay-services
VERSION ?= $(shell git describe --tags --always --dirty 2>/dev/null || date -u +%Y%m%d-%H%M)
LDFLAGS := -s -w -X $(MODULE)/internal/buildinfo.Version=$(VERSION)
BINARIES := http-request-every-second pages-banned-domain internal-monitoring incident-monitoring clickhouse-sync bunny-machine-stats looking-glass

build:
	go build ./...

# Static linux/amd64 binaries in bin/, one per service.
build-linux:
	@for b in $(BINARIES); do \
		CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="$(LDFLAGS)" -o bin/$$b ./cmd/$$b || exit 1; \
	done
	@ls -l bin/

test:
	go test ./...

test-race:
	go test -race ./...

fmt:
	gofmt -w $(shell find . -name '*.go')
	go run golang.org/x/tools/cmd/goimports@latest -w -local $(MODULE) $(shell find . -name '*.go')

vet:
	go vet ./...

check: fmt vet test-race

clean:
	rm -rf bin/
