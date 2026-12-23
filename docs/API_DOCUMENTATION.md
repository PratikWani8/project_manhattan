# API Documentation

All endpoints are served under `/api` on the Express backend (default `http://localhost:5000`). Unless noted otherwise, protected endpoints require:

```http
Authorization: Bearer <jwt_token>
Content-Type: application/json
```

All `/api/events/:id/*` endpoints enforce both `authenticate` and `verifyEventOwnership` (`Event.ownerId === req.user.id`).

---

## 1. Health Check

### Get API Health
- **Method & Path**: `GET /api/health`
- **Auth**: Public
- **Response (`200 OK`)**:
```json
{
  "status": "ok",
  "service": "ThreeShots API",
  "aiConfigured": true,
  "model": "openai/gpt-oss-120b",
  "timestamp": "2026-12-14T13:30:00.000Z"
}
```
*(Note: `model` is omitted when `NODE_ENV=production`.)*

---

## 2. Authentication (`/api/auth`)

Rate-limited by `authLimiter` (60 requests / 15 min per IP outside `test`).

| Method | Path | Purpose | Auth | Status Codes |
|---|---|---|---|---|
| `POST` | `/api/auth/register` | Register a new organizer account | Public | `201`, `400`, `409` |
| `POST` | `/api/auth/login` | Authenticate with email & password | Public | `200`, `400`, `401` |
| `POST` | `/api/auth/demo-login` | Authenticate seeded demo role (`ENABLE_DEMO_LOGIN=true` only) | Public | `200`, `400`, `403`, `404` |
| `POST` | `/api/auth/logout` | Revoke current JWT (`jti`) & log out | Bearer JWT | `200`, `401` |
| `GET` | `/api/auth/me` | Return authenticated user profile | Bearer JWT | `200`, `401` |

#### Example: `POST /api/auth/login`
Request:
```json
{
  "email": "organizer@threeshots.demo",
  "password": "DemoOrganizer@2026!"
}
```
Response (`200 OK`):
```json
{
  "token": "<jwt_token>",
  "user": {
    "id": "675f...",
    "name": "Demo Event Organizer",
    "email": "organizer@threeshots.demo",
    "role": "organizer",
    "isDemo": true
  }
}
```

> **Note on Password Reset**: There is no `/api/auth/forgot-password` backend endpoint. The `/forgot-password` frontend route displays a local confirmation message only.

---

## 3. Dashboard (`/api/dashboard`)

| Method | Path | Purpose | Auth | Status Codes |
|---|---|---|---|---|
| `GET` | `/api/dashboard/overview` | Aggregated user event counts, budget totals, deadlines, and recent agent runs | Bearer JWT | `200`, `401` |
| `GET` | `/api/dashboard/activity` | Latest 25 `ActivityLog` entries for the authenticated user | Bearer JWT | `200`, `401` |

---

## 4. Events & Multi-Agent Orchestration (`/api/events`)

| Method | Path | Purpose | Auth & Ownership | Status Codes |
|---|---|---|---|---|
| `POST` | `/api/events` | Create event + initial `Budget` & `Schedule` | Bearer JWT | `201`, `400`, `401` |
| `GET` | `/api/events` | List owned events (`?page=1&limit=20&status=`) | Bearer JWT | `200`, `400`, `401` |
| `GET` | `/api/events/:id` | Get full event document | Owner only | `200`, `400`, `401`, `403`, `404` |
| `PATCH` | `/api/events/:id` | Update event settings or `venueLayout` | Owner only | `200`, `400`, `401`, `403`, `404` |
| `DELETE` | `/api/events/:id` | Delete event + all 9 child collections | Owner only | `200`, `400`, `401`, `403`, `404` |
| `POST` | `/api/events/:id/plan` | Start asynchronous 3-agent orchestration via Rust gRPC (`orchestrationLimiter`: 25 / 5 min) | Owner only | `202`, `401`, `403`, `404`, `409`, `503` |
| `GET` | `/api/events/:id/plan/:executionId` | Poll Rust runtime execution status, stage, cycle, and progress | Owner only | `200`, `400`, `401`, `403`, `404` |
| `POST` | `/api/events/:id/plan/:executionId/cancel` | Cooperatively cancel an active Rust execution | Owner only | `200`, `400`, `401`, `403`, `404` |
| `GET` | `/api/events/:id/agents` | Latest execution per agent + verification status | Owner only | `200`, `401`, `403`, `404` |
| `GET` | `/api/events/:id/executions` | Latest 60 `AgentExecution` records | Owner only | `200`, `401`, `403`, `404` |
| `GET` | `/api/events/:id/verification` | Verification status + latest Devil's Advocate audit | Owner only | `200`, `401`, `403`, `404` |
| `POST` | `/api/events/:id/verification/accept` | Manually approve an event in `requires_manual_review` | Owner only | `200`, `400`, `401`, `403`, `404` |
| `GET` | `/api/events/:id/weather` | Live Open-Meteo weather forecast for event date & location | Owner only | `200`, `401`, `403`, `404` |

#### Example: `POST /api/events/:id/plan` (Async Compatibility Strategy)
- **Migration Change:** Previously held the HTTP connection open synchronously (`200 OK`). In the Go + Rust architecture, Go acquires the atomic MongoDB lock, submits `StartExecution` to Rust over gRPC, spawns a background `StreamExecutionEvents` consumer that persists records and forwards Socket.IO updates to `event:<eventId>`, and immediately returns **`202 Accepted`**:
```json
{
  "executionId": "550e8400-e29b-41d4-a716-446655440000",
  "runId": "run_a1b2c3d4e5f6",
  "eventId": "675f...",
  "status": "queued",
  "verificationStatus": "in_progress",
  "acceptedAt": "2026-12-22T06:50:00Z",
  "message": "Multi-agent planning started asynchronously. Subscribe to event room for live progress."
}
```
- **Conflict (`409 Conflict`)**: `{ "error": "AI planning is already in progress for this event. Please wait for the current run to finish." }`

---

## 5. Workspace Sub-Routes (`/api/events/:id/...`)

All workspace routes require `Bearer JWT` + `verifyEventOwnership`.

### 5.1 Schedule & Checklist (`scheduleRoutes.ts`)
| Method | Path | Purpose | Status Codes |
|---|---|---|---|
| `GET` | `/api/events/:id/schedule` | Get schedule (auto-creates empty schedule if missing) | `200`, `401`, `403`, `404` |
| `PATCH` | `/api/events/:id/schedule` | Replace activities & run `validateSchedule` conflict detection | `200`, `400`, `401`, `403`, `404` |
| `POST` | `/api/events/:id/schedule/validate` | Re-run deterministic conflict validation | `200`, `404` |
| `PATCH` | `/api/events/:id/checklist/:stepId` | Toggle execution checklist item (`{ completed: boolean }`) | `200`, `400`, `404` |

### 5.2 Budget & Expenses (`budgetRoutes.ts`)
| Method | Path | Purpose | Status Codes |
|---|---|---|---|
| `GET` | `/api/events/:id/budget` | Get 11-category budget & expenses | `200`, `404` |
| `PATCH` | `/api/events/:id/budget` | Update `totalBudget` or `categories` (rejects overruns with `400`) | `200`, `400`, `404` |
| `POST` | `/api/events/:id/budget/optimize` | Generate, `approve`, or `reject` deterministic budget reduction proposal | `200`, `400`, `404` |
| `POST` | `/api/events/:id/expenses` | Record an actual expense (`201 Created`) | `201`, `400`, `404` |

### 5.3 Tasks (`taskRoutes.ts`)
| Method | Path | Purpose | Status Codes |
|---|---|---|---|
| `GET` | `/api/events/:id/tasks` | List all tasks for the event | `200` |
| `POST` | `/api/events/:id/tasks` | Create manual task (`M-XXXXXX`) | `201`, `400` |
| `PATCH` | `/api/events/:id/tasks/:taskId` | Update task status, priority, deadline, or notes | `200`, `400`, `404` |

### 5.4 Guests & QR Check-In (`guestRoutes.ts`)
| Method | Path | Purpose | Status Codes |
|---|---|---|---|
| `GET` | `/api/events/:id/guests` | List event guests | `200` |
| `POST` | `/api/events/:id/guests` | Add guest & generate unique `invitationId` | `201`, `400`, `409` |
| `PATCH` | `/api/events/:id/guests/:guestId` | Update guest RSVP / dietary / accessibility fields | `200`, `400`, `404` |
| `POST` | `/api/events/:id/guests/check-in` | Validate `{ invitationId }` and check in; blocks duplicates (`409`) | `200`, `400`, `404`, `409` |

### 5.5 Vendors (`vendorRoutes.ts`)
| Method | Path | Purpose | Status Codes |
|---|---|---|---|
| `GET` | `/api/events/:id/vendors` | List event vendors | `200` |
| `POST` | `/api/events/:id/vendors` | Add vendor (`priceSource: 'user_provided'`) | `201`, `400` |
| `PATCH` | `/api/events/:id/vendors/:vendorId` | Update vendor quote, availability, or selection | `200`, `400`, `404` |
| `DELETE` | `/api/events/:id/vendors/:vendorId` | Remove vendor | `200`, `400`, `404` |

### 5.6 Risks (`riskRoutes.ts`)
| Method | Path | Purpose | Status Codes |
|---|---|---|---|
| `GET` | `/api/events/:id/risks` | List risks (`?severity=&status=`) sorted by impact & probability | `200`, `400` |
| `PATCH` | `/api/events/:id/risks/:riskId` | Update risk status or mitigation notes | `200`, `400`, `404` |

### 5.7 Digital Twin Layout Optimizer (`layoutRoutes.ts`)
| Method | Path | Purpose | Status Codes |
|---|---|---|---|
| `POST` | `/api/events/:id/layout/optimize` | AI + deterministic venue layout optimization (`orchestrationLimiter`) | `200`, `400`, `500` |

### 5.8 What-If Simulations (`simulationRoutes.ts`)
| Method | Path | Purpose | Status Codes |
|---|---|---|---|
| `POST` | `/api/events/:id/simulations` | Create and run isolated what-if simulation | `201`, `400` |
| `GET` | `/api/events/:id/simulations` | List all simulations for the event | `200` |
| `GET` | `/api/events/:id/simulations/:simulationId` | Get single simulation details | `200`, `400`, `404` |
| `POST` | `/api/events/:id/simulations/:simulationId/apply` | Approve & apply a `completed` simulation to the live event (`409` if already applied) | `200`, `400`, `404`, `409` |

### 5.9 Reports & Activity (`reportRoutes.ts`)
| Method | Path | Purpose | Status Codes |
|---|---|---|---|
| `GET` | `/api/events/:id/reports` | Aggregate event, tasks, schedule, budget, risks, vendors, guests, agents, and weather | `200` |
| `POST` | `/api/events/:id/reports/generate` | Log report export event | `200` |
| `POST` | `/api/events/:id/post-event` | Save post-event analytics, mark event `completed`, return comparison & recommendations | `200`, `400` |
| `GET` | `/api/events/:id/activity` | Latest 50 `ActivityLog` entries for the event | `200` |

---

## 6. Admin Console (`/api/admin`)

Requires `Bearer JWT` + `requireRole('admin')`. Non-admins receive `403 Forbidden`.

| Method | Path | Purpose | Status Codes |
|---|---|---|---|
| `GET` | `/api/admin/overview` | Platform counts, agent execution breakdown, events by verification status, users, and recent logs | `200`, `401`, `403` |
| `PATCH` | `/api/admin/users/:userId/role` | Update another user's role (`admin` / `organizer`; blocks self-modification with `400`) | `200`, `400`, `401`, `403`, `404` |

---

## 7. Standard Error Format

All errors are formatted by `errorHandler` (`backend/src/middleware/errorHandler.ts`):
- Zod validation (`400`): `{ "error": "Validation failed", "details": { "<field>": ["..."] } }`
- Application / Auth / Ownership (`400`, `401`, `403`, `404`, `409`): `{ "error": "<message>" }`
- Unhandled server error (`500`): `{ "error": "Internal server error" }` (in `production`).
