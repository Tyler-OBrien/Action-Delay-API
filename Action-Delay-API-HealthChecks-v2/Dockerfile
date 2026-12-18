# Stage 1: build
FROM golang:1.27.5-alpine AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -o /bin/healthchecks ./cmd/healthchecks

# distroless has no shell, so the state directory has to exist before the copy.
RUN mkdir /state

# Stage 2: runtime
FROM gcr.io/distroless/static:nonroot
COPY --from=builder /bin/healthchecks /healthchecks
COPY --from=builder --chown=nonroot:nonroot /state /state
EXPOSE 5199
ENTRYPOINT ["/healthchecks"]
