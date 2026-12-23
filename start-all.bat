#!/bin/bash
echo "=========================================================="
echo "                      ThreeShots"
echo "=========================================================="

echo "[1/3] Starting Rust Agent Runtime (gRPC 127.0.0.1:50051)..."
(cd agent-runtime-rust && cargo run) &

echo "[2/3] Starting Go API & Socket.IO Backend (Port 5000)..."
(cd backend-go && go run ./cmd/server) &

echo "[3/3] Starting React Frontend (Port 5173)..."
(cd frontend && npm run dev) &

echo "All services running in background. Press Ctrl+C to stop."
wait
