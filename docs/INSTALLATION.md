# Installation & Local Setup Guide

This guide explains how to install, configure, seed, and run **ThreeShots** locally.

---

## 0. Polyglot Stack Setup (Go Backend + Rust Runtime + React Frontend)

Prerequisites: **Go 1.26+**, **Rust (stable) + Cargo**, **Node.js 20+**, **MongoDB 7.x**, and a **Groq API key**.

```bash
# 1. Configure environment files
cp agent-runtime-rust/.env.example agent-runtime-rust/.env
cp backend-go/.env.example backend-go/.env
cp frontend/.env.example frontend/.env

# Key agent-runtime-rust/.env variables:
#   GROQ_API_KEY=gsk_...
#   GROQ_PLANNING_API_KEY=gsk_...        # optional dedicated planning key
#   GROQ_MODEL=openai/gpt-oss-120b       # planning & layout optimizer
#   GROQ_SIMULATION_MODEL=qwen/qwen3.8-27b  # What-If Simulation only

# 2. Seed demo accounts (optional, idempotent)
cd backend-go && go run ./cmd/seed

# 3. Run all 3 services (PowerShell on Windows; auto-resolves cargo.exe & go.exe)
.\start-all.ps1

# Or start manually in 3 terminals:
cd agent-runtime-rust && cargo run       # Internal gRPC on 127.0.0.1:50051
cd backend-go && go run ./cmd/server     # REST + Socket.IO v4 on http://localhost:5000
cd frontend && npm run dev               # Vite React UI on http://localhost:5173
```

---

## 1. System Requirements & Prerequisites (Legacy Node Reference)

- **Node.js**: v20.x or newer (matches `node:20-alpine` in `backend/Dockerfile` and `@types/node` `^22.10.2`)
- **npm**: v10.x or newer
- **MongoDB**: Local MongoDB 7.x instance (`mongodb://127.0.0.1:27017/threeshots`) or a MongoDB Atlas URI
- **Git**: For cloning the repository
- **Groq API Key**: Required to run the AI planning agents and AI venue layout optimizer (obtainable from Groq Console; without it, non-AI workspace CRUD still functions, while AI orchestration returns an explicit configuration error)
- **Docker Desktop** *(optional)*: Required only if running via Docker Compose (`docker-compose.yml`) or Kubernetes (`k8s/`)

---

## 2. Clone the Repository

```bash
git clone https://github.com/PratikWani8/ThreeShots.git
cd ThreeShots
```

---

## 3. Install Dependencies

ThreeShots uses separate `backend/` and `frontend/` packages (there is no root `package.json`).

### Backend
```bash
cd backend
npm install
```

### Frontend
```bash
cd ../frontend
npm install
```

---

## 4. Application Configuration

### Backend Configuration (`backend/.env`)

Copy `backend/.env.example` to `backend/.env`:

```bash
cp backend/.env.example backend/.env
```

Safe placeholder example for `backend/.env`:

```env
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/threeshots
JWT_SECRET=replace_with_a_strong_random_secret_at_least_32_characters
GROQ_API_KEY=gsk_your_groq_api_key_here
GROQ_PLANNING_API_KEY=gsk_your_optional_dedicated_planning_key_here
GROQ_MODEL=openai/gpt-oss-120b
FRONTEND_URL=http://localhost:5173
NODE_ENV=development
ENABLE_DEMO_LOGIN=true
DEMO_ADMIN_PASSWORD=DemoAdmin@2026!
DEMO_ORGANIZER_PASSWORD=DemoOrganizer@2026!
```

**Important configuration rules enforced by `backend/src/config/env.ts`:**
- In `NODE_ENV=production`, `JWT_SECRET` **must** be explicitly set, at least `32` characters long, and must not contain `replace_with_a_strong`.
- `GROQ_PLANNING_API_KEY` is used exclusively by the three multi-agent planning agents (`Mastermind`, `Workhorse`, `Devil's Advocate`). If omitted, those agents fall back to `GROQ_API_KEY`. Other AI features (`layoutOptimizer`) always use `GROQ_API_KEY`.
- `FRONTEND_URL` supports comma-separated origins for CORS (e.g., `http://localhost:5173,http://localhost:8080`).

### Frontend Configuration (`frontend/.env`)

Copy `frontend/.env.example` to `frontend/.env`:

```bash
cp frontend/.env.example frontend/.env
```

```env
VITE_API_URL=http://localhost:5000
```

> Leave `VITE_API_URL=""` when serving behind an Nginx reverse proxy (such as Docker Compose or Kubernetes) so requests use relative `/api/*` and `/socket.io/*` paths.

---

## 5. Database Setup & Demo Seeding

Ensure MongoDB is running locally on port `27017` (or set `MONGODB_URI` to your cluster), then seed the demo accounts and sample verified event:

```bash
cd backend
npm run seed
```

This idempotently creates/updates:
- **Demo Platform Admin**: `admin@threeshots.demo` (password from `DEMO_ADMIN_PASSWORD`)
- **Demo Event Organizer**: `organizer@threeshots.demo` (password from `DEMO_ORGANIZER_PASSWORD`)
- **Sample Event**: *Vertex AI Builders Summit 2026* with tasks, schedule, 11-category budget, risks, vendors, guests, and agent execution records.

---

## 6. Running the Application

### Option A: Start Both Services Together (Windows)

From the repository root, run the included launcher script:

```powershell
# PowerShell
.\start-all.ps1
```

```cmd
:: Command Prompt
start-all.bat
```

### Option B: Run Services Independently (Development)

**Terminal 1 — Backend (`http://localhost:5000`):**
```bash
cd backend
npm run dev
```

**Terminal 2 — Frontend (`http://localhost:5173`):**
```bash
cd frontend
npm run dev
```

Verify backend health at `http://localhost:5000/api/health`.

### Option C: Run the Complete Stack with Docker Compose

From the repository root:

```bash
cp .env.docker.example .env.docker
# Edit .env.docker with a strong JWT_SECRET and your GROQ_API_KEY
docker compose --env-file .env.docker up --build
```

Access the application at `http://localhost:8080`. To seed the Docker MongoDB container:

```bash
docker compose exec backend node dist/scripts/seed.js
```

---

## 7. Production Build Commands

### Backend
```bash
cd backend
npm run typecheck
npm run build
npm run start
```
Compiles TypeScript into `backend/dist/` and runs `node dist/index.js`.

### Frontend
```bash
cd frontend
npm run typecheck
npm run build
npm run preview
```
Compiles TypeScript (`tsc -b`) and bundles the production SPA into `frontend/dist/`.
