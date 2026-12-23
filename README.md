<div align="center">

<img src="assets/threeshots.png" alt="ThreeShots - AI Multi-Agent Event Intelligence & Management Platform" width="400px" />

# ThreeShots

**Three Agents. One Perfectly Planned Event.**

[![React](https://img.shields.io/badge/React-18.3-13161B?style=flat-square&logo=react&logoColor=8AA4FF)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-13161B?style=flat-square&logo=typescript&logoColor=8AA4FF)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6.0-13161B?style=flat-square&logo=vite&logoColor=E6B85C)](https://vite.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3.4-13161B?style=flat-square&logo=tailwindcss&logoColor=8AA4FF)](https://tailwindcss.com/)
[![Three.js](https://img.shields.io/badge/Three.js-R3F_3D-13161B?style=flat-square&logo=threedotjs&logoColor=F5F5F5)](https://threejs.org/)
[![Go](https://img.shields.io/badge/Go-1.26%2B_Gin-13161B?style=flat-square&logo=go&logoColor=8AA4FF)](https://go.dev/)
[![Rust](https://img.shields.io/badge/Rust-Tokio_%2B_Tonic_gRPC-13161B?style=flat-square&logo=rust&logoColor=E6B85C)](https://www.rust-lang.org/)
[![MongoDB](https://img.shields.io/badge/MongoDB-7.x_Driver-13161B?style=flat-square&logo=mongodb&logoColor=55C995)](https://www.mongodb.com/)
[![Groq AI](https://img.shields.io/badge/AI-Groq_Structured_JSON-13161B?style=flat-square&logo=openai&logoColor=E6B85C)](https://groq.com/)
[![Open-Meteo](https://img.shields.io/badge/Weather-Open--Meteo-13161B?style=flat-square&logo=icloud&logoColor=8AA4FF)](https://open-meteo.com/)
[![Docker](https://img.shields.io/badge/Docker-Compose-13161B?style=flat-square&logo=docker&logoColor=8AA4FF)](docs/DEPLOYMENT.md)
[![Kubernetes](https://img.shields.io/badge/Kubernetes-Kustomize-13161B?style=flat-square&logo=kubernetes&logoColor=8AA4FF)](docs/KUBERNETES.md)
[![Vitest](https://img.shields.io/badge/Tested_with-Vitest_%2B_axe--core-13161B?style=flat-square&logo=vitest&logoColor=55C995)](docs/TESTING.md)
[![Docs](https://img.shields.io/badge/Docs-Complete_Suite-13161B?style=flat-square&logo=readthedocs&logoColor=55C995)](docs/README.md)

</div>

---

**ThreeShots** is an AI multi-agent event intelligence and operations platform built for real-world event execution. Instead of relying on a single-turn LLM prompt or static checklist, ThreeShots coordinates three specialized server-side agents **Mastermind**, **Workhorse**, and **Devil's Advocate** through schema-validated JSON contracts, deterministic backend verification, and bounded correction loops.

![ThreeShots](./assets/threeshots_product_video.gif)

---

## Table of Contents

- [Multi-Agent Architecture](#multi-agent-architecture)
- [Core Platform Modules](#core-platform-modules)
- [Security & Access Control](#security--access-control)
- [Technology Stack](#technology-stack)
- [Repository Structure](#repository-structure)
- [Getting Started](#getting-started)
- [Docker & Kubernetes Deployment](#docker--kubernetes-deployment)
- [Verification & Testing](#verification--testing)
- [Documentation Index (`docs/`)](#documentation-index-docs)

---

## Multi-Agent Architecture

ThreeShots uses a **polyglot architecture**:
- **Frontend (`frontend/`)**: Existing React 18 + TypeScript + Vite SPA (REST + Socket.IO v4).
- **Main Backend (`backend-go/`)**: Go (Gin + MongoDB Driver + Socket.IO v4 gateway + gRPC client) owning auth, RBAC, REST APIs, MongoDB persistence, and real-time event forwarding.
- **Multi-Agent Orchestration Runtime (`agent-runtime-rust/`)**: Rust (Tokio + Tonic gRPC + Prost + Reqwest) owning Mastermind, Workhorse, Devil's Advocate, deterministic validation, Groq API execution, correction loops, timeouts, and cancellation.
- **Legacy Reference (`backend/`)**: Preserved temporarily as a migration reference until full live MongoDB/Groq regression sign-off.

```mermaid
flowchart LR
    U["React Frontend\n(REST + Socket.IO)"] --> GO["Go Backend\n(Gin + Socket.IO v4 Gateway)"]
    GO <-->|"gRPC + Protobuf\n(internal only)"| RS["Rust Agent Runtime\n(Tokio + Tonic)"]
    RS --> MM["Mastermind\nStrategic Planner"]
    MM -->|"Validated Task DAG"| WH["Workhorse\nExecution Specialist"]
    WH -->|"Schedule + 11-Category Budget"| DV["Deterministic Validator\nDAG · Resource Overlaps · Budget Ceiling"]
    DV -->|"Audit Findings"| DA["Devil's Advocate\nIndependent Auditor"]
    DA -->|"Cycle <= 3"| WH
    DA -->|"Structural Gaps"| MM
    GO --> DB[("MongoDB\n(12 Collections)")]
    RS --> GROQ["Groq API"]
```

### Agent Separation of Duties

| Agent | Role | Responsibility |
| :--- | :--- | :--- |
| **Mastermind** | Strategic Planner | Decomposes event requirements into a dependency-aware task DAG (`T1..Tn`) with priorities, assigned roles, durations, deadlines, required resources, and completion criteria. |
| **Workhorse** | Execution Specialist | Converts Mastermind's strategy into timed event-day and preparation schedules, exclusive-resource assignments, actionable checklists, and 11-category budget allocations capped by `totalBudget`. |
| **Devil's Advocate** | Independent Auditor | Audits the complete plan alongside deterministic backend checks. Flags schedule overlaps, budget breaches, capacity mismatches, and operational risks; routes corrections back up to 3 cycles. |

### Deterministic Guardrails & Quota Isolation

- **Task Graph Integrity (`validateTaskGraph`)**: 3-color DFS cycle detection, self-dependency rejection, and missing dependency verification.
- **Exclusive-Resource Scheduling (`validateSchedule`)**: Minute-level overlap detection across same-date activities sharing exclusive resources, plus event-window bounds checking (`[startTime, endTime]`).
- **Financial Ceiling Enforcement (`validateBudgetAllocations`)**: Server-side summation across all 11 categories (`Venue`, `Catering`, `Decoration`, `Sound and lighting`, `Photography`, `Marketing`, `Transportation`, `Staff`, `Equipment`, `Miscellaneous`, `Emergency reserve`) with explicit provenance (`user_provided`, `verified_external`, `ai_estimate`).
- **Non-Bypassable Verification**: Even if an LLM auditor returns `approved`, the backend overrides the verdict to `changes_requested` if deterministic checks fail. Plans unresolved after `3` cycles move to `requires_manual_review` for explicit organizer sign-off (`POST /api/events/:id/verification/accept`).
- **Dedicated Planning & Simulation Models**: Multi-agent planning (`Mastermind`, `Workhorse`, `Devil's Advocate`) uses `GROQ_PLANNING_API_KEY` (falling back to `GROQ_API_KEY`) with `GROQ_MODEL` (default `openai/gpt-oss-120b`). What-If Simulation (`RunSimulation`) uses `GROQ_SIMULATION_MODEL` (e.g., `qwen/qwen3.8-27b`, falling back to `GROQ_MODEL`). Other AI features (`layout_optimizer`) use `GROQ_API_KEY`.

For deeper details, see [System Architecture](docs/SYSTEM_ARCHITECTURE.md) and [Data Flow](docs/DATA_FLOW.md).

---

## Core Platform Modules

- **Interactive 3D Hero Landing Page**: Dark-mode-locked editorial landing page (`LandingPage.tsx`, no theme toggle on landing only) featuring a WebGL2 `<GhostFibers />` animated background, typewriter copy, desktop mouse-scrubbed hero video, event-type selection pills paired with a desktop-only transparent `<DitherVeil />` (`ogl`, `#c2abd8` paper), and a rigged 3D humanoid robot (`InteractiveRobot.tsx`) whose `Head` bone tracks the cursor on desktop (`>= 768px`). Dashboard and workspace views keep full Light/Dark theme toggling.
- **Live Agent Control Center**: Draggable React Flow (`@xyflow/react`) orchestration graph with left-side zoom/lock controls, real-time Socket.IO room updates (`event:<id>`), cycle counters, expandable execution logs, and **Accept Manual Review** sign-off.
- **Intelligent Scheduling Engine**: FullCalendar (`dayGrid`, `timeGrid`, `listWeek`) timeline with preparation tasks, inline activity editing, and deterministic conflict revalidation.
- **Dynamic Budget Optimizer**: Recharts analytics, itemized expense logging, and human-approved rebalancing proposals (`POST /api/events/:id/budget/optimize`) across flexible categories.
- **Task Checklist & Dependencies**: Mastermind dependency-linked tasks (`T1..Tn`), manual tasks (`M-*`), and Workhorse toggleable execution steps.
- **What-If Simulation Lab**: Isolated scenario modeling (guest surges, budget cuts, venue/date changes) with side-by-side deltas and single-use **Approve & Apply** promotion.
- **Event Venue Digital Twin**: 2D SVG drag-and-drop floor-plan editor (`0.5m` grid snapping, keyboard arrow nudging, overlap & crowd-density alerts), React Three Fiber 3D preview, and **Optimize with AI** (`POST /api/events/:id/layout/optimize`) with deterministic overlap/capacity sanitization.
- **Predictive Risk & Weather Contingency**: 5×5 probability/impact risk matrix plus live Open-Meteo geocoding, 16-day forecasts, and Open-Meteo Archive historical climate baselines for events further ahead.
- **Guest Management & QR Check-In**: Guest registry, dietary/accessibility notes, unique QR passes (`TS-<EVENT5>-<HEX8>` via `qrcode.react`), and duplicate-blocked check-in (`409 Conflict`).
- **Vendor Tracking & Reporting**: 7-category vendor quote tracker, multi-section `jsPDF` verification reports, formula-injection-sanitized CSV exports, and post-event planned-vs-actual analytics.
- **Platform Admin Console**: Role-protected `/admin` view of registered users, event counts, and system-wide agent execution metrics.

See [Features](docs/FEATURES.md) for implementation status across every capability.

---

## Security & Access Control

- **Authentication & Revocation**: `bcryptjs` (`12` rounds), `HS256` JWTs (`24h` expiry, `jti` UUID), and MongoDB TTL-backed `RevokedToken` enforcement across both REST and Socket.IO handshakes.
- **IDOR & Ownership Isolation**: `verifyEventOwnership` validates ObjectIds and enforces `event.ownerId === req.user.id` on every `/api/events/:id/*` endpoint and Socket.IO room join.
- **Input & Export Hardening**: `helmet`, `cors` allowlist (`FRONTEND_URL`), `express.json({ limit: '2mb' })`, recursive `sanitizeInput` (stripping `$`, `.`, `__proto__`, `constructor`, `prototype`), Zod runtime validation, tiered `express-rate-limit` rules, and CSV/PDF sanitization.

See [Security](docs/SECURITY.md) and [Authentication](docs/AUTHENTICATION.md) for the complete security audit.

---

## Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 18.3, TypeScript 5.7, Vite 6.0, Tailwind CSS 3.4, Framer Motion 11, TanStack Query 5, React Hook Form + Zod v4, FullCalendar 6, React Flow 12, Recharts 2, Three.js + React Three Fiber + Drei, `ogl` (`DitherVeil`), jsPDF + `jspdf-autotable`, `qrcode.react`, `socket.io-client` |
| **Backend** | Go 1.26+, Gin 1.10, official `mongo-driver` v1.17, `golang-jwt/jwt/v5`, `bcrypt`, `zishang520/socket.io` v3 (Socket.IO v4 compatible), `grpc-go` v1.71, `google.golang.org/protobuf` |
| **Agent Runtime** | Rust (stable), Tokio, Tonic 0.12 (gRPC), Prost 0.13 (Protobuf), Reqwest (Rustls), Serde, Thiserror, Tracing, UUID |
| **Database** | MongoDB 7 (12 preserved collections with compound & TTL indexes) |
| **AI & External APIs** | Groq Chat Completions API (`GROQ_MODEL`, default `openai/gpt-oss-120b`; `GROQ_SIMULATION_MODEL` for What-If simulation, e.g. `qwen/qwen3.8-27b`), Open-Meteo Geocoding, Forecast & Archive APIs |
| **Testing & Quality** | `go test`, `cargo test`, Vitest, React Testing Library, `jsdom`, `axe-core`, ESLint (`jsx-a11y`), Prettier (plus legacy Supertest + `mongodb-memory-server` suite in `backend/`) |
| **Infrastructure** | Docker, Docker Compose, Nginx 1.27 Alpine, Kubernetes + Kustomize (`k8s/`) |

See [Tech Stack](docs/TECH_STACK.md) for exact versions and module usage.

---

## Repository Structure

```text
ThreeShots/
├── assets/                  # Branding and documentation media
├── agent-runtime-rust/      # Rust multi-agent orchestration runtime (internal gRPC :50051)
│   ├── Dockerfile           # Multi-stage Rust production image
│   ├── proto/               # agent_runtime.proto (threeshots.agent.v1)
│   ├── src/
│   │   ├── agents/          # Mastermind, Workhorse, Devil's Advocate, layout_optimizer
│   │   ├── config/          # Env config (incl. GROQ_MODEL & GROQ_SIMULATION_MODEL)
│   │   ├── contracts/       # Shared execution & plan JSON contracts
│   │   ├── execution/       # Async execution lifecycle & state store
│   │   ├── groq/            # Groq HTTP client (retries, timeouts, JSON repair)
│   │   ├── grpc/            # Tonic gRPC server implementation
│   │   ├── observability/   # Tracing setup
│   │   ├── orchestration/   # 3-cycle closed-loop & simulation orchestrators
│   │   ├── runtime/         # Execution lock, cancellation & streaming coordinator
│   │   ├── state/           # Execution state machine
│   │   └── validators/      # Deterministic task_graph, schedule, budget & layout checks
│   └── tests/               # Runtime, validator & orchestration tests
├── backend-go/              # Go HTTP/REST + Socket.IO v4 gateway backend (:5000)
│   ├── Dockerfile           # Multi-stage Go production image
│   ├── cmd/
│   │   ├── seed/            # Idempotent demo account & sample event seeder
│   │   └── server/          # Main HTTP + Socket.IO server entrypoint
│   ├── internal/
│   │   ├── agentclient/     # gRPC client wrapper for agent-runtime-rust
│   │   ├── auth/            # JWT signing/verification & bcrypt helpers
│   │   ├── config/          # Environment loading & validation
│   │   ├── database/        # MongoDB driver & EmbeddedDocument -> bson.M registry
│   │   ├── handlers/        # Auth, dashboard, events, workspace, reports & admin handlers
│   │   ├── middleware/      # Auth, RBAC, event ownership, sanitization & rate limiting
│   │   ├── models/          # 12 MongoDB structs & typed DTOs (incl. SimulationComparison)
│   │   ├── routes/          # Gin route registration
│   │   ├── services/        # Business logic & Open-Meteo weather service
│   │   ├── sockets/         # Authenticated Socket.IO v4 gateway (event:<id> rooms)
│   │   └── utils/           # Activity logging & helpers
│   ├── proto/agentv1/       # Generated Go protobuf/gRPC bindings
│   └── tests/               # Route & live Go <-> Rust gRPC interop tests
├── backend/                 # Legacy Node.js/Express backend (temporary migration reference)
├── docs/                    # Complete technical documentation suite (18 guides)
├── frontend/
│   ├── Dockerfile           # Multi-stage Vite build + Nginx 1.27 Alpine image
│   ├── nginx.conf           # SPA fallback + /api/ & /socket.io/ reverse proxy
│   ├── public/              # Static assets (ts_logo.png, models/humanoid-robot.glb)
│   └── src/
│       ├── components/      # GhostFibers, DitherVeil, InteractiveRobot, ProtectedRoute, UI primitives
│       ├── features/        # 11 Event Workspace tab modules + Digital Twin utilities
│       ├── hooks/           # useAuth, useTheme, useDebounce, usePageMeta
│       ├── layouts/         # Responsive collapsible operations shell
│       ├── pages/           # Landing, Auth, Dashboard, Create Event, Workspace, Admin
│       ├── services/        # Typed fetch API client & Socket.IO singleton
│       ├── test/            # RTL workflow & axe-core accessibility test suites
│       ├── types/           # TypeScript domain interfaces
│       └── utils/           # Currency, date, and sanitized CSV/PDF export helpers
├── k8s/                     # Production-ready Kubernetes & Kustomize manifests (incl. agent-runtime/)
├── start-all.ps1            # Windows PowerShell launcher for Rust runtime, Go backend & frontend
├── start-all.bat            # Windows CMD launcher wrapper
└── docker-compose.yml       # 4-service local stack (mongodb, agent-runtime, backend, frontend)
```

---

## Getting Started

### 1. Prerequisites

- **Go** 1.26+
- **Rust** (stable) + **Cargo**
- **Node.js** 20+ and **npm**
- **MongoDB** 7.x (local instance or MongoDB Atlas connection string)
- **Groq API Key** (for live multi-agent planning, What-If simulation, and AI layout optimization)

### 2. Environment Setup

```bash
cp agent-runtime-rust/.env.example agent-runtime-rust/.env
cp backend-go/.env.example backend-go/.env
cp frontend/.env.example frontend/.env   # optional when using default http://localhost:5000 in dev
```

Set `GROQ_API_KEY` (and optionally `GROQ_PLANNING_API_KEY` and `GROQ_SIMULATION_MODEL`) in `agent-runtime-rust/.env`, and `MONGODB_URI` / `JWT_SECRET` in `backend-go/.env`.

### 3. Install & Run Locally

```bash
# Install frontend dependencies
cd frontend && npm install
cd ..

# Optionally seed demo accounts (idempotent)
cd backend-go && go run ./cmd/seed
cd ..

# Start Rust runtime, Go backend, and React frontend together (Windows)
.\start-all.ps1   # PowerShell (auto-resolves cargo.exe & go.exe paths)
start-all.bat     # Command Prompt

# Or start each service manually in separate terminals:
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

For full setup details and production build commands, see [Installation Guide](docs/INSTALLATION.md).

---

## Docker & Kubernetes Deployment

### Docker Compose

ThreeShots includes multi-stage Dockerfiles (`agent-runtime-rust/Dockerfile`, `backend-go/Dockerfile`, `frontend/Dockerfile`), Nginx reverse-proxy config (`frontend/nginx.conf`), and `docker-compose.yml` (`mongodb`, `agent-runtime`, `backend`, `frontend`):

```bash
# 1. Create Docker env file and set a strong >=32-char JWT_SECRET + Groq API keys
cp .env.docker.example .env.docker

# 2. Build and start MongoDB, Rust Agent Runtime, Go Backend API, and Nginx Frontend (http://localhost:8080)
docker compose --env-file .env.docker up -d --build
```

### Kubernetes (`k8s/`)

Kustomize manifests live in `k8s/` with Namespace, ConfigMap, Secrets template, MongoDB PVC + Deployment, internal `agent-runtime` Deployment + Service, non-root Go `backend` Deployment + Service, Frontend Deployment + Service, NGINX Ingress, and HPAs:

```bash
kubectl apply -k k8s/
kubectl get pods -n threeshots
```

See [Deployment Guide](docs/DEPLOYMENT.md) and [Kubernetes Guide](docs/KUBERNETES.md) for image loading, TLS, Ingress, HPA, and production checklists.

---

## Verification & Testing

```bash
# Rust Agent Runtime checks
cd agent-runtime-rust
cargo check --tests
cargo test

# Go Backend checks
cd backend-go
go build ./...
go test -v ./...

# Frontend checks (format, lint, typecheck, production bundle, RTL + axe-core tests)
cd frontend
npm run typecheck
npm run build
npm run test:coverage
```

See [Testing Guide](docs/TESTING.md) for test boundaries and suite breakdowns.

---

## Documentation Index (`docs/`)

Start with **[docs/README.md](docs/README.md)** for the guided developer reading order, or jump directly to any topic:

| Category | Document | Description |
| :--- | :--- | :--- |
| **Index** | [docs/README.md](docs/README.md) | Central documentation hub and reading order |
| **Overview** | [docs/PROJECT_OVERVIEW.md](docs/PROJECT_OVERVIEW.md) | Problem statement, objectives, scope, and limitations |
| **Features** | [docs/FEATURES.md](docs/FEATURES.md) | Complete feature catalog with implementation statuses |
| **Architecture** | [docs/SYSTEM_ARCHITECTURE.md](docs/SYSTEM_ARCHITECTURE.md) | 3-tier & multi-agent architecture with Mermaid diagrams |
| **Data Flow** | [docs/DATA_FLOW.md](docs/DATA_FLOW.md) | Request, Socket.IO orchestration, simulation, and layout flows |
| **Tech Stack** | [docs/TECH_STACK.md](docs/TECH_STACK.md) | Verified frameworks, libraries, and versions |
| **Database** | [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) | All 12 Mongoose schemas, indexes, and ER diagram |
| **API** | [docs/API_DOCUMENTATION.md](docs/API_DOCUMENTATION.md) | REST API endpoints, auth rules, and payload examples |
| **Frontend** | [docs/FRONTEND_DOCUMENTATION.md](docs/FRONTEND_DOCUMENTATION.md) | React routing, TanStack Query, `GhostFibers`, `DitherVeil`, 11 workspace tabs, and theming |
| **Backend** | [docs/BACKEND_DOCUMENTATION.md](docs/BACKEND_DOCUMENTATION.md) | Go backend, Rust gRPC agent runtime, validators, and legacy Express reference |
| **Auth** | [docs/AUTHENTICATION.md](docs/AUTHENTICATION.md) | Registration, `HS256` JWT, `RevokedToken` logout, and RBAC |
| **Security** | [docs/SECURITY.md](docs/SECURITY.md) | Implemented security controls and production recommendations |
| **Installation** | [docs/INSTALLATION.md](docs/INSTALLATION.md) | Local environment setup and production build commands |
| **Testing** | [docs/TESTING.md](docs/TESTING.md) | Vitest, Supertest, `mongodb-memory-server`, and `axe-core` |
| **Deployment** | [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Docker Compose, Kubernetes overview, and PaaS guidance |
| **Kubernetes** | [docs/KUBERNETES.md](docs/KUBERNETES.md) | Full Kustomize, Ingress, HPA, PVC, and rollback runbook |
| **Troubleshooting** | [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Fixes for startup, MongoDB, auth, CORS, and Groq AI errors |
| **Changelog** | [docs/CHANGELOG.md](docs/CHANGELOG.md) | Verified repository changes and security updates |
