# Backend & Multi-Agent Runtime Documentation

ThreeShots runs a **Go backend (`backend-go/`)** paired with a **Rust multi-agent orchestration runtime (`agent-runtime-rust/`)** over internal gRPC (`proto/agent_runtime.proto`). The legacy Node.js/Express backend has been removed.

---

## 1. Go Backend (`backend-go/`)

- **Framework**: Gin `v1.10.0` HTTP server, official MongoDB Go Driver `v1.17.3`, `golang-jwt/jwt/v5`, `golang.org/x/crypto/bcrypt`, `zishang520/socket.io/servers/socket/v3` (Socket.IO v4 compatible), and `google.golang.org/grpc v1.71.0`.
- **Entrypoints**:
  - `cmd/server/main.go` — Loads environment config, connects MongoDB, dials `agent-runtime-rust` over gRPC, attaches Gin REST routes and Socket.IO v4 handlers, and listens on `PORT` (default `5000`).
  - `cmd/seed/main.go` — Idempotent demo admin, demo organizer, and sample event seeder.
- **Internal Packages**:
  - `internal/config/` — Loads `PORT`, `MONGODB_URI`, `JWT_SECRET`, `FRONTEND_URL`, `ENV`, `ENABLE_DEMO_LOGIN`, `AGENT_RUNTIME_ADDR`, `AGENT_RUNTIME_TOKEN`, and `GROQ_MODEL`.
  - `internal/database/mongo.go` — Connects to MongoDB and registers a custom `bsontype.EmbeddedDocument -> bson.M` decoder so untyped nested BSON documents serialize cleanly as JSON objects rather than `primitive.D` arrays.
  - `internal/models/` — Structs and JSON/BSON mappings for all 12 MongoDB collections, including typed `SimulationComparison` (with non-nil `Warnings` slice).
  - `internal/auth/` — `HS256` JWT signing/verification (`jti` UUIDs) and `bcrypt` password hashing.
  - `internal/middleware/` — JWT verification + `RevokedToken` check, RBAC, strict `event.ownerId` ownership checks, input sanitization, rate limiting, and error handling.
  - `internal/agentclient/` — gRPC client wrapping `threeshots.agent.v1.AgentRuntimeService`.
  - `internal/sockets/` — Authenticated Socket.IO v4 gateway with owner-verified `event:<eventId>` rooms.
  - `internal/services/` — Business logic and Open-Meteo weather contingency client.
  - `internal/handlers/` & `internal/routes/` — Auth, dashboard, events, 9 workspace modules, reports, and admin endpoints.
  - `internal/utils/` — Activity logging and shared helpers.
  - `proto/agentv1/` — Generated Go protobuf/gRPC bindings from `agent-runtime-rust/proto/agent_runtime.proto`.

---

## 2. Rust Multi-Agent Runtime (`agent-runtime-rust/`)

- **Framework**: Tokio async runtime, Tonic `0.12` (gRPC server), Prost `0.13` (Protobuf), Reqwest (Rustls), Serde, Thiserror, Tracing, and UUID.
- **gRPC Contract (`proto/agent_runtime.proto`)**:
  - Service: `threeshots.agent.v1.AgentRuntimeService` (internal port `50051`, never exposed publicly).
  - RPCs: `StartExecution`, `GetExecutionStatus`, `CancelExecution`, `StreamExecutionEvents`, `RunSimulation`, `OptimizeLayout`, `Health`.
- **Modules (`src/`)**:
  - `config/` — Environment configuration: `GRPC_ADDR`, `AGENT_RUNTIME_TOKEN`, `GROQ_API_KEY`, `GROQ_PLANNING_API_KEY`, `GROQ_MODEL` (default `openai/gpt-oss-120b`), `GROQ_SIMULATION_MODEL` (e.g. `qwen/qwen3.8-27b`, used solely for `RunSimulation` with fallback to `GROQ_MODEL`), `GROQ_TIMEOUT_MS`, `MAX_CORRECTION_CYCLES`, `EXECUTION_TIMEOUT_SECS`, `RUST_LOG`.
  - `groq/` — Groq Chat Completions HTTP client with timeouts, rate-limit retries, and JSON response validation/repair.
  - `agents/` — `mastermind.rs`, `workhorse.rs`, `devils_advocate.rs`, and `layout_optimizer.rs`.
  - `validators/` — Deterministic validators for `task_graph` (3-color DFS cycle check), `schedule` (minute-level exclusive-resource conflicts & event window), `budget` (11 categories + ceiling), and `layout` (overlaps & seating capacity).
  - `orchestration/` & `runtime/` & `execution/` & `state/` — Async 3-cycle closed-loop coordinator, explicit typed execution states, duplicate-run locking, cancellation (`watch` channel), and event streaming.
  - `grpc/` — Tonic service implementation mapping runtime results/errors to gRPC responses.
  - `observability/` & `errors/` & `contracts/` — Structured tracing, typed error hierarchy, and shared JSON contracts.

---

## 3. Execution Flow

1. Go receives `POST /api/events/:id/plan`, verifies JWT and event ownership, and initiates an asynchronous gRPC `StartExecution` call to Rust (returning `202 Accepted` immediately).
2. Rust acquires a per-event execution lock, runs **Mastermind** -> `task_graph` validation -> up to `3` cycles of **Workhorse** -> deterministic checks + **Devil's Advocate**, and streams progress events back over `StreamExecutionEvents`.
3. Go forwards progress events to the Socket.IO room `event:<eventId>` and persists the final `Task`, `Schedule`, `Budget`, `Risk`, `AgentExecution`, and `Event` verification state to MongoDB.
4. Plans unresolved after `3` correction cycles enter `requires_manual_review` for explicit organizer sign-off (`POST /api/events/:id/verification/accept`).
