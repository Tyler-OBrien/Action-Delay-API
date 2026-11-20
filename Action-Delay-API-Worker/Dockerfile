FROM golang:1.27.3-alpine AS builder

WORKDIR /build

RUN apk add --no-cache git

COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o worker .

FROM alpine:latest

RUN apk add --no-cache ca-certificates iputils

WORKDIR /app

COPY --from=builder /build/worker .

EXPOSE 7843

ENTRYPOINT ["./worker", "-config", "appsettings.json"]
