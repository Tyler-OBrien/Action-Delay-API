.PHONY: build build-linux deploy-bundle test fmt vet check

build:
	go build ./...

# Static linux/amd64 binary, matching what the Dockerfile produces.
build-linux:
	CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="-s -w" \
		-o healthchecks-linux-amd64 ./cmd/healthchecks

# Refresh the binary inside deploy/. The config there is maintained by hand - it differs
# from the working config.yaml by design (empty location_name, absolute state_path).
deploy-bundle: build-linux
	cp healthchecks-linux-amd64 deploy/action-delay-healthchecks
	chmod +x deploy/action-delay-healthchecks deploy/install.sh
	@echo "deploy/ ready:" && ls -1 deploy/

test:
	go test ./...

fmt:
	gofmt -w $(shell find . -name '*.go')
	goimports -w -local action-delay-api-healthchecks/v2 $(shell find . -name '*.go')

vet:
	go vet ./...

check: fmt vet test
