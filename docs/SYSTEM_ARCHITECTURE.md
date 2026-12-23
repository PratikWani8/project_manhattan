# System Architecture

ThreeShots follows a **polyglot service architecture**: a React 18 + Vite frontend, a **Go** HTTP/REST + Socket.IO v4 gateway backend (`backend-go/`), and a dedicated **Rust** multi-agent orchestration runtime (`agent-runtime-rust/`) connected over internal **gRPC + Protocol Buffers** (`threeshots.agent.v1`). MongoDB remains the single database owned by Go, while outbound Groq LLM inference runs exclusively inside Rust.

---

## 1. High-Level Architecture

```mermaid
flowchart LR
    User["User Browser (React 18 + Vite)"]
    Nginx["Nginx / Ingress Proxy"]
    GoAPI["Go Backend (Gin + Socket.IO v4 Gateway :5000)"]
    RustRT["Rust Agent Runtime (Tonic gRPC :50051, internal only)"]
    Agents["Mastermind -> Workhorse -> Deterministic Validator -> Devil's Advocate"]
    DB[("MongoDB (12 Preserved Collections)")]
    Groq["Groq Chat Completions API (api.groq.com)"]
    Weather["Open-Meteo API (Geocoding & Forecast)"]

    User -->|"HTTPS / WSS (Socket.IO v4)"| Nginx
    Nginx -->|"/api/* & /socket.io/*"| GoAPI
    Nginx -->|"Static SPA & .glb"| User
    GoAPI <-->|"gRPC + Protobuf (StartExecution / StreamExecutionEvents / Status / Cancel)"| RustRT
    RustRT --> Agents
    Agents -->|"Structured JSON Prompts"| Groq
    GoAPI -->|"Outdoor Event Forecast"| Weather
    GoAPI -->|"Official MongoDB Go Driver"| DB
    GoAPI -->|"Real-Time Room Events (event:id)"| User
```

*(All runtime backend requests go through `backend-go/` and delegate multi-agent orchestration over gRPC to `agent-runtime-rust/`.)*

---

## 2. Frontend Architecture

- **Framework**: React 18 + TypeScript + Vite (`frontend/src/`).
- **Routing & Code Splitting**: `react-router-dom` with `React.lazy` and `Suspense` route-level splitting in [App.tsx](../frontend/src/App.tsx).
- **State Management**:
  - **Server State**: `@tanstack/react-query` (`QueryClient` with `staleTime: 15000`, `retry: 1`, `refetchOnWindowFocus: false`).
  - **Auth & Theme State**: React Context providers (`AuthProvider` in `hooks/useAuth.tsx`, `ThemeProvider` in `hooks/useTheme.tsx`).
  - **Real-Time Updates**: `socket.io-client` singleton (`services/socket.ts`) subscribing to `event:<eventId>` rooms inside `EventWorkspacePage.tsx`.
- **Visualization & 3D**:
  - `@xyflow/react` for the draggable 3-agent workflow DAG.
  - `@fullcalendar/react` for interactive event scheduling.
  - `recharts` for budget and analytics charts.
  - `three`, `@react-three/fiber`, and `@react-three/drei` for the landing page 3D robot and Digital Twin 3D venue preview.
  - Custom WebGL2 `<GhostFibers />` background and `ogl`-powered transparent `<DitherVeil />` (desktop only) on the dark-mode-locked `LandingPage.tsx`.

---

## 3. Backend & Agent Runtime Architecture

- **Go Backend (`backend-go/`)**: Gin 1.10 HTTP/REST API + Socket.IO v4 gateway (`zishang520/socket.io/servers/socket/v3`) + official MongoDB Go Driver (`v1.17.3`) + internal gRPC client (`google.golang.org/grpc`).
  - **Entry (`cmd/server/main.go`, `cmd/seed/main.go`)**: Loads config, connects MongoDB with a custom `bsontype.EmbeddedDocument -> bson.M` registry, initializes the gRPC client to `agent-runtime-rust`, mounts Gin routes and Socket.IO handlers, and listens on `PORT`.
  - **Middleware (`internal/middleware/`)**: `HS256` JWT verification & `RevokedToken` check, RBAC, strict `event.ownerId` ownership enforcement, input sanitization, rate limiting, and error handling.
  - **Handlers & Services (`internal/handlers/`, `internal/services/`)**: Auth, dashboard, events, 9 workspace modules, admin, and Open-Meteo weather contingency service.
- **Rust Multi-Agent Runtime (`agent-runtime-rust/`)**: Tokio + Tonic gRPC server (`threeshots.agent.v1.AgentRuntimeService`, internal port `50051`) owning Mastermind, Workhorse, Devil's Advocate, `layout_optimizer`, deterministic validators (`task_graph`, `schedule`, `budget`, `layout`), Groq HTTP client, correction loops, timeouts, and cancellation.
- **Legacy Node.js/Express backend removed.** The Go backend (`backend-go/`) and Rust agent runtime (`agent-runtime-rust/`) are the sole backend services.

---

## 4. Database Architecture

- **MongoDB** 7 (`mongo:7` in Docker/K8s) accessed via Go's official `mongo-driver` v1.17.3 across 12 preserved collections.
- **Collections**: `users`, `revokedtokens`, `events`, `tasks`, `schedules`, `budgets`, `risks`, `vendors`, `guests`, `simulations`, `agentexecutions`, `activitylogs`.
- **Isolation**: Every workspace collection stores an indexed `eventId` referencing `Event._id`, and every `Event` stores an indexed `ownerId` referencing `User._id`. Deleting an event cascades across all 9 child collections.

---

## 5. AI Multi-Agent Service Architecture

All three agents use `callGroqStructured` (`backend/src/agents/groqClient.ts`) with Zod runtime schema validation and automatic JSON repair/retry:

```mermaid
flowchart TD
    Start["POST /api/events/:id/plan"] --> Lock["Atomic Event Lock\n(verificationStatus != 'in_progress')"]
    Lock --> MM["Agent 1: Mastermind\n(Strategic Task DAG & Priorities)"]
    MM --> DAGCheck["Deterministic Task Graph Check\n(Missing deps & 3-color DFS cycle check)"]
    DAGCheck --> LoopStart["Cycle 1..3"]
    LoopStart --> WH["Agent 2: Workhorse\n(11-Cat Budget, Schedule, Checklist)"]
    WH --> DetAudit["Deterministic Audit\n(Budget sum, Schedule window, Resource overlaps)"]
    WH --> DA["Agent 3: Devil's Advocate\n(Independent Audit & Risk Detection)"]
    DA --> Gate{"Both Audits Pass?"}
    DetAudit --> Gate
    Gate -->|"Yes"| Verified["Persist Plan -> status: planned\nverificationStatus: verified"]
    Gate -->|"No & Cycle < 3"| LoopStart
    Gate -->|"No & Cycle == 3"| Manual["Persist Plan -> status: planned\nverificationStatus: requires_manual_review"]
```

- **Dedicated Keys & Models**: Multi-agent planning (`mastermind`, `workhorse`, `devils_advocate`) resolves `GROQ_PLANNING_API_KEY` first (falling back to `GROQ_API_KEY`) with `GROQ_MODEL` (default `openai/gpt-oss-120b`). What-If Simulation (`RunSimulation`) uses `GROQ_SIMULATION_MODEL` (e.g., `qwen/qwen3.8-27b`, falling back to `GROQ_MODEL`). Other AI features such as `layout_optimizer` use `GROQ_API_KEY`.
- **Prompt Injection Defense**: Untrusted user strings (`name`, `description`, `location`, requirements) are delimited in `<event_data>` / `<untrusted_event_context>` blocks with explicit system instructions not to treat data fields as commands.

---

## 6. Third-Party Integrations

| Integration | Purpose | Transport | Failure Behavior |
|---|---|---|---|
| **Groq API** (`api.groq.com/openai/v1/chat/completions`) | Structured JSON inference for Mastermind, Workhorse, Devil's Advocate, and Layout Optimizer | HTTPS `fetch` with `AbortController` (60s default timeout) | Fast-fails on `404`; retries `429` up to 4 times with `Retry-After` backoff; falls back if `json_validate_failed` (`400`) |
| **Open-Meteo** (`geocoding-api.open-meteo.com`, `api.open-meteo.com`) | Geocoding and daily weather forecast for outdoor events | HTTPS `fetch` (`AbortSignal.timeout(8000)`) | Returns `{ available: false, unavailableReason }` without fabricating weather data |

---

## 7. Communication Between Services

- **Browser -> Backend (REST)**: HTTPS/HTTP JSON requests via `apiRequest` (`frontend/src/services/api.ts`) with `Authorization: Bearer <token>`. In Docker/Kubernetes, Nginx proxies `/api/` to `http://backend:5000`.
- **Browser <-> Backend (WebSocket)**: Socket.IO (`socket.io-client`) authenticates in the handshake using the JWT, then emits `join:event` with an acknowledgment callback. The server verifies `Event.ownerId === socket.data.userId` before joining room `event:<eventId>`.
- **Backend -> MongoDB**: Persistent Mongoose connection pool via `MONGODB_URI`.

---

## 8. Request-Processing Workflow

1. **Ingress / Proxy**: Routes `/api/*` and `/socket.io/*` to the backend, and `/` to static frontend assets.
2. **Global Express Pipeline**: `helmet` -> `cors` -> `express.json({ limit: '2mb' })` -> `sanitizeInput` (strips `$`, `.`, `__proto__`, `constructor`, `prototype`) -> `apiLimiter`.
3. **Route Security**: `authenticate` verifies `HS256` JWT and checks `RevokedToken`; `requireRole('admin')` protects `/api/admin/*`; `verifyEventOwnership` validates `:id` ObjectId and enforces `event.ownerId === req.user.id`.
4. **Validation & Persistence**: Route handlers validate payloads via Zod schemas (`validators/schemas.ts`), execute business logic / MongoDB writes, emit Socket.IO room updates, and pass errors to `errorHandler`.
