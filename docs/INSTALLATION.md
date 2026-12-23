# Installation & Local Setup Guide

This guide explains how to install, configure, seed, and run **ThreeShots** locally using the **Go backend**, **Rust multi-agent runtime**, and **React frontend**.

---

## 1. Prerequisites

- **Go** `1.26+`
- **Rust (stable) + Cargo**
- **Node.js** `20+` and **npm** (for the React + Vite frontend build tooling)
- **MongoDB** `7.x` (local instance at `mongodb://127.0.0.1:27017/threeshots` or a MongoDB Atlas URI)
- **Groq API Key** (for live multi-agent planning, What-If simulation, and AI layout optimization)
- **Docker Desktop** *(optional)*: For Docker Compose or Kubernetes deployments

---

## 2. Clone the Repository

```bash
git clone https://github.com/PratikWani8/ThreeShots.git
cd ThreeShots
```

---

## 3. Environment Configuration

Copy each service's `.env.example` file:

```bash
cp agent-runtime-rust/.env.example agent-runtime-rust/.env
cp backend-go/.env.example backend-go/.env
cp frontend/.env.example frontend/.env
```

### Rust Agent Runtime (`agent-runtime-rust/.env`)

```env
GRPC_ADDR=127.0.0.1:50051
AGENT_RUNTIME_TOKEN=
GROQ_API_KEY=gsk_your_groq_api_key_here
GROQ_PLANNING_API_KEY=
GROQ_MODEL=openai/gpt-oss-120b
GROQ_SIMULATION_MODEL=qwen/qwen3.8-27b
GROQ_TIMEOUT_MS=60000
MAX_CORRECTION_CYCLES=3
EXECUTION_TIMEOUT_SECS=300
RUST_LOG=info,threeshots_agent_runtime=debug
```

- `GROQ_PLANNING_API_KEY` is used by the three planning agents (`Mastermind`, `Workhorse`, `Devil's Advocate`) and falls back to `GROQ_API_KEY` when empty.
- `GROQ_SIMULATION_MODEL` is used **only** by What-If Simulation (`RunSimulation`) and falls back to `GROQ_MODEL` when empty.

### Go Backend (`backend-go/.env`)

```env
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/threeshots
JWT_SECRET=replace_with_a_strong_64_char_secret_key_for_development
FRONTEND_URL=http://localhost:5173
ENV=development
ENABLE_DEMO_LOGIN=true
DEMO_ADMIN_PASSWORD=DemoAdmin@2026!
DEMO_ORGANIZER_PASSWORD=DemoOrganizer@2026!
AGENT_RUNTIME_ADDR=127.0.0.1:50051
AGENT_RUNTIME_TOKEN=
GROQ_MODEL=openai/gpt-oss-120b
```

- In `ENV=production`, use a strong random `JWT_SECRET` of at least 32 characters and set `ENABLE_DEMO_LOGIN=false` unless running a public demo.
- `FRONTEND_URL` supports comma-separated origins for CORS.

### React Frontend (`frontend/.env`)

```env
VITE_API_URL=http://localhost:5000
```

> Leave `VITE_API_URL=""` when serving behind an Nginx reverse proxy (Docker Compose or Kubernetes) so requests use relative `/api/*` and `/socket.io/*` paths.

---

## 4. Install Frontend Dependencies & Seed Database

```bash
# Install frontend dependencies
cd frontend && npm install
cd ..

# Optionally seed demo accounts and a sample verified event (idempotent)
cd backend-go && go run ./cmd/seed
cd ..
```

---

## 5. Run the Application

### Option A: Windows Launcher Script

```powershell
# PowerShell (auto-resolves cargo.exe & go.exe paths)
.\start-all.ps1
```

```cmd
:: Command Prompt
start-all.bat
```

### Option B: Run in 3 Separate Terminals

```bash
# Terminal 1 - Rust Agent Runtime (internal gRPC on 127.0.0.1:50051)
cd agent-runtime-rust
cargo run

# Terminal 2 - Go Backend API + Socket.IO v4 (http://localhost:5000)
cd backend-go
go run ./cmd/server

# Terminal 3 - React Frontend dev server (http://localhost:5173)
cd frontend
npm run dev
```

Verify Go backend health at `http://localhost:5000/api/health`.

### Option C: Docker Compose

```bash
cp .env.docker.example .env.docker
# Edit .env.docker with a strong JWT_SECRET and Groq API keys
docker compose --env-file .env.docker up -d --build
```

Access the application at `http://localhost:8080`.

---

## 6. Production Build Commands

```bash
# Rust Agent Runtime
cd agent-runtime-rust && cargo build --release

# Go Backend
cd backend-go && go build -o bin/server ./cmd/server

# React Frontend
cd frontend && npm run typecheck && npm run build
```
