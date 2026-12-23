# Multi-stage production Dockerfile for ThreeShots Go Backend
FROM golang:1.26-alpine AS builder
WORKDIR /app

COPY go.mod go.sum* ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/threeshots-server ./cmd/server \
    && CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/threeshots-seed ./cmd/seed

FROM alpine:3.21 AS runner
RUN apk --no-cache add ca-certificates wget \
    && addgroup -S -g 1000 threeshots \
    && adduser -S -u 1000 -G threeshots threeshots

WORKDIR /app
COPY --from=builder /out/threeshots-server /usr/local/bin/threeshots-server
COPY --from=builder /out/threeshots-seed /usr/local/bin/threeshots-seed

USER threeshots
ENV ENV=production
ENV PORT=5000
EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:5000/api/health || exit 1

CMD ["threeshots-server"]
