# Backend Documentation

> **Migration Note:** ThreeShots has been migrated to a **Go backend (`backend-go/`)** paired with a **Rust multi-agent orchestration runtime (`agent-runtime-rust/`)** over internal gRPC (`proto/agent_runtime.proto`). The legacy Express/TypeScript backend (`backend/`) documented below is preserved temporarily as a migration reference until full live MongoDB + Groq regression sign-off.

### New Go Backend (`backend-go/`)
- `cmd/server/main.go` — Gin HTTP server, MongoDB driver, gRPC client, Socket.IO v4 gateway (`zishang520/socket.io/servers/socket/v3`).
- `cmd/seed/main.go` — Idempotent demo admin/organizer seeder.
- `internal/database/mongo.go` — Registers a custom `bsontype.EmbeddedDocument -> bson.M` decoder so untyped nested BSON documents serialize as JSON objects rather than `primitive.D` arrays.
- `internal/models/` — Typed domain structs including `SimulationComparison` (with non-nil `Warnings` slice) and `map[string]any` fields.
- `internal/config`, `internal/auth`, `internal/middleware`, `internal/services`, `internal/agentclient`, `internal/sockets`, `internal/utils`, `internal/handlers`, `internal/routes`.
- `proto/agentv1/` — Generated Go protobuf/gRPC bindings from `agent-runtime-rust/proto/agent_runtime.proto`.

### New Rust Multi-Agent Runtime (`agent-runtime-rust/`)
- `proto/agent_runtime.proto` — Versioned gRPC contract (`threeshots.agent.v1.AgentRuntimeService`: `StartExecution`, `GetExecutionStatus`, `CancelExecution`, `StreamExecutionEvents`, `RunSimulation`, `OptimizeLayout`, `Health`).
- `src/config` — Environment config including `GROQ_MODEL` (default `openai/gpt-oss-120b`), `GROQ_PLANNING_API_KEY` (fallback `GROQ_API_KEY`), and `GROQ_SIMULATION_MODEL` (e.g. `qwen/qwen3.8-27b`, used solely for `RunSimulation` with fallback to `GROQ_MODEL`).
- `src/errors`, `src/contracts`, `src/state`, `src/validators` (`task_graph`, `schedule`, `budget`, `layout`), `src/groq`, `src/agents` (`mastermind`, `workhorse`, `devils_advocate`, `layout_optimizer`), `src/execution`, `src/orchestration`, `src/runtime`, `src/grpc`, `src/observability`.

---

## Legacy Reference Backend (`backend/`)

The legacy ThreeShots backend is an **Express 4 + TypeScript + Mongoose + Socket.IO** server located in `backend/`.

---

## 1. Folder Structure

```text
backend/src/
├── index.ts                 # HTTP server bootstrap, DB connect, Socket.IO init
├── app.ts                   # Express app factory (security middleware, routes, error handler)
├── config/
│   ├── db.ts                # Mongoose connectDB / disconnectDB helpers
│   └── env.ts               # Zod-validated environment config
├── agents/
│   ├── groqClient.ts        # Groq fetch transport, 429 backoff, JSON repair, Zod validation
│   ├── mastermind.ts        # Agent 1: Strategic Planner prompt & schema
│   ├── workhorse.ts         # Agent 2: Execution Specialist prompt & schema
│   ├── devilsAdvocate.ts    # Agent 3: Independent Auditor prompt & schema
│   └── layoutOptimizer.ts   # Venue Digital Twin AI layout optimizer + deterministic fit
├── orchestration/
│   ├── orchestrator.ts      # 3-cycle closed-loop multi-agent coordinator
│   ├── deterministicValidator.ts # Task DAG cycle check, schedule overlap check, budget math
│   └── simulationOrchestrator.ts # Isolated what-if simulation runner
├── middleware/
│   ├── auth.ts              # JWT verification, RevokedToken check, requireRole()
│   ├── eventOwnership.ts    # Validates :id ObjectId & enforces Event.ownerId === req.user.id
│   ├── rateLimiter.ts       # authLimiter, apiLimiter, orchestrationLimiter
│   ├── sanitizeInput.ts     # Strips $, ., __proto__, constructor, prototype from body/query
│   ├── validateObjectId.ts  # Validates route ObjectId params
│   └── errorHandler.ts      # Centralized ZodError, AppError, and 500 JSON formatting
├── models/                  # 12 Mongoose schemas
├── routes/                  # authRoutes, dashboardRoutes, eventRoutes, adminRoutes, workspace/*
├── services/
│   ├── authService.ts       # bcrypt hashing, HS256 JWT signing, demo auth, token revocation
│   └── weatherService.ts    # Open-Meteo geocoding & 16-day daily forecast client
├── sockets/
│   └── socketServer.ts      # Socket.IO JWT handshake + owner-verified event:<id> rooms
├── scripts/
│   └── seed.ts              # Seeds Demo Admin, Demo Organizer, and sample verified event
├── utils/
│   ├── activityLogger.ts    # Writes ActivityLog records
│   └── logger.ts            # Structured JSON/console logger
└── validators/
    └── schemas.ts           # Zod schemas for all API inputs and agent outputs
```

---

## 2. Server Initialization (`index.ts` & `app.ts`)

1. `env.ts` validates `process.env` with Zod on module load and exits with code `1` if invalid (for example, missing `JWT_SECRET` in `production`).
2. `connectDB()` connects Mongoose to `MONGODB_URI`.
3. `createApp()` builds the Express instance with `trust proxy`, `helmet`, `cors`, `express.json({ limit: '2mb' })`, `sanitizeInput`, `apiLimiter`, `/api/health`, `/api/auth`, `/api/dashboard`, `/api/events`, `/api/admin`, 404 fallback, and `errorHandler`.
4. `initSocketServer(httpServer)` attaches Socket.IO to the same HTTP server and begins listening on `PORT`.

---

## 3. Core Services & Orchestration Modules

### `groqClient.ts`
- Calls `https://api.groq.com/openai/v1/chat/completions` with `GROQ_MODEL` and `AbortController` timeout (`60000ms` default).
- Adds `reasoning_effort: 'low'` and higher `max_tokens` (`3500` vs `2500`) automatically for `gpt-oss` / `qwen` models.
- Retries HTTP `429` up to `4` times using `Retry-After` or Groq's `try again in Xs` hint.
- Falls back from `response_format: { type: 'json_object' }` if Groq returns `400 json_validate_failed`.

### `orchestrator.ts`
- Acquires an atomic lock on `Event` (`verificationStatus: { $ne: 'in_progress' }`).
- Runs **Mastermind**, checks task dependencies with `validateTaskGraph`, then runs up to `MAX_CORRECTION_CYCLES = 3` iterations of **Workhorse** -> **Deterministic Audit** + **Devil's Advocate**.
- Persists `Task`, `Budget`, `Schedule`, `Risk`, and `AgentExecution` records and emits Socket.IO progress events to `event:<eventId>`.

### `deterministicValidator.ts`
- `validateTaskGraph`: Checks for missing task dependencies, self-dependencies, and cycles (3-color DFS).
- `validateSchedule`: Checks `endTime > startTime`, main-event bounds (`[event.startTime, event.endTime]`), and same-date overlapping activities sharing `exclusiveResources`.
- `validateBudgetAllocations` & `buildBudgetOptimizationProposal`: Enforces sum <= `totalBudget` and proposes proportional reductions across flexible categories.

---

## 4. Logging & Error Handling

- `errorHandler.ts` maps `ZodError` -> `400`, `AppError` -> custom status code, and unexpected errors -> `500` (hiding internal messages in `production`).
- `logger.ts` emits structured log entries without logging secrets or tokens.
