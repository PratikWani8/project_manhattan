# Data Flow

This document traces how data moves between the React frontend, **Go API & Socket.IO v4 gateway** (`backend-go/`), **Rust Multi-Agent Orchestration Runtime** (`agent-runtime-rust/` via internal gRPC), MongoDB, Groq AI, and Open-Meteo.

> **Async Execution Flow (`POST /api/events/:id/plan`):** Go validates JWT + event ownership, atomically locks the event in MongoDB (`verificationStatus != "in_progress"`), calls Rust `StartExecution` over gRPC, immediately returns **`202 Accepted`**, and consumes `StreamExecutionEvents` in the background to persist `AgentExecution`/plan records and broadcast Socket.IO events (`agent:started`, `agent:thinking`, `agent:review`, `agent:completed`, `agent:failed`, `agent:correction`, `plan:updated`, `task:updated`, `budget:updated`, `risk:created`) to room `event:<eventId>`.

---

## 1. Standard Authenticated Request-Response Flow

```mermaid
sequenceDiagram
    participant UI as React Component / TanStack Query
    participant API as apiRequest (api.ts)
    participant MW as Express Middleware
    participant Route as Workspace Route
    participant DB as MongoDB

    UI->>API: Trigger mutation / query
    API->>MW: HTTP + Authorization: Bearer JWT
    MW->>MW: helmet -> cors -> sanitizeInput -> apiLimiter
    MW->>MW: authenticate() + verifyEventOwnership()
    MW->>Route: req.user, req.eventDoc
    Route->>Route: Zod schema.parse(req.body)
    Route->>DB: Mongoose read / write
    DB-->>Route: Persisted document
    Route-->>UI: JSON response (200 / 201)
    UI->>UI: Invalidate React Query cache & re-render
```

---

## 2. Multi-Agent Orchestration & Real-Time Data Flow

When an organizer clicks **Run Multi-Agent Planning** in `AgentControlCenterTab.tsx`:

```mermaid
sequenceDiagram
    participant UI as EventWorkspacePage + AgentControlCenterTab
    participant IO as Socket.IO Server
    participant Orch as orchestrateEventPlan()
    participant MM as Mastermind Agent
    participant WH as Workhorse Agent
    participant DA as Devil's Advocate + Deterministic Checks
    participant Groq as Groq API
    participant DB as MongoDB

    UI->>IO: join:event (eventId)
    IO-->>UI: ack { ok: true }
    UI->>Orch: POST /api/events/:id/plan
    Orch->>DB: Lock Event (verificationStatus = 'in_progress')
    Orch->>Groq: Mastermind prompt (GROQ_PLANNING_API_KEY)
    Groq-->>MM: Structured JSON (tasks, strategy)
    Orch->>IO: emit agent:started / agent:thinking
    Orch->>Orch: validateTaskGraph(tasks)

    loop Cycle 1..3 until passed
        Orch->>Groq: Workhorse prompt (budget, schedule, checklist)
        Groq-->>WH: Structured JSON
        Orch->>Orch: runDeterministicAudit(tasks, budget, schedule)
        Orch->>Groq: Devil's Advocate prompt + audit context
        Groq-->>DA: Structured JSON (approved, issues, risks)
        Orch->>IO: emit agent:review / progress
    end

    Orch->>DB: Replace AI Tasks, Budget categories, Schedule, Risks; unlock Event
    Orch->>IO: emit plan:updated
    Orch-->>UI: 200 OK { runId, verificationStatus, cyclesCompleted }
    UI->>UI: Refetch event, tasks, schedule, budget, risks, executions
```

---

## 3. What-If Simulation Data Flow

1. User submits modified constraints in `SimulationTab.tsx` -> `POST /api/events/:id/simulations`.
2. Backend snapshots `originalConstraints` from `Event`, creates a `Simulation` (`status: 'running'`), and runs `runSimulationOrchestration` using `GROQ_PLANNING_API_KEY`.
3. `Simulation` stores `generatedPlan` and `comparison` deltas (`status: 'completed'`) **without touching** live `Event`, `Budget`, or `Schedule` documents.
4. Only if the user clicks **Approve & Apply** (`POST /api/events/:id/simulations/:simulationId/apply`) does the backend update `Event`, `Budget`, and `Schedule` and mark the simulation `approved` (preventing duplicate application).

---

## 4. Digital Twin AI Layout Optimization Flow

1. User drags elements in `DigitalTwinTab.tsx` (saving `venueLayout` via `PATCH /api/events/:id`) or clicks **Optimize with AI** (`POST /api/events/:id/layout/optimize`).
2. `layoutOptimizer.ts` sends current venue dimensions and guest count to Groq using `GROQ_API_KEY`.
3. `sanitizeAndFitLayout` deterministically resolves any remaining bounding-box overlaps and scales seating capacity to meet `event.guestCount`.
4. The frontend displays the proposed layout for user preview/acceptance before persisting.
