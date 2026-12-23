# Multi-stage production Dockerfile for ThreeShots Rust Agent Runtime
FROM rust:1.85-bookworm AS builder
WORKDIR /app

COPY Cargo.toml build.rs ./
COPY proto ./proto
COPY src ./src

RUN cargo build --release --locked 2>/dev/null || cargo build --release

FROM debian:bookworm-slim AS runner
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 1000 --create-home threeshots

WORKDIR /app
COPY --from=builder /app/target/release/threeshots-agent-runtime /usr/local/bin/threeshots-agent-runtime

USER threeshots
ENV GRPC_ADDR=0.0.0.0:50051
ENV RUST_LOG=info

EXPOSE 50051
CMD ["threeshots-agent-runtime"]
