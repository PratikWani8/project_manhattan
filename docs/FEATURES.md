# Features

This document catalogs every feature in **ThreeShots**, grounded in the actual frontend and backend implementation.

## Implementation Status Legend

| Status | Meaning |
|---|---|
| **Implemented** | End-to-end frontend UI, backend API, validation, and database persistence are active. |
| **Partially Implemented** | UI or partial backend support exists, with documented gaps (e.g., no SMTP transport). |
| **Planned** | Not yet implemented; tracked for future iterations. |

---

## Feature Matrix

### 1. Multi-Agent Event Planning Orchestration
- **Status**: **Implemented**
- **Description**: Coordinates three specialized AI agents—**Mastermind** (Strategic Planner), **Workhorse** (Execution Specialist), and **Devil's Advocate** (Independent Auditor)—to generate and verify a complete event plan.
- **Purpose**: Produce realistic, constraint-checked plans rather than unverified single-prompt outputs.
- **How It Works**:
  1. `orchestrateEventPlan` atomically locks the event (`verificationStatus: 'in_progress'`) to prevent duplicate concurrent runs.
  2. **Mastermind** generates prioritized tasks with dependencies (`T1`, `T2`, ...).
  3. **Workhorse** generates an 11-category budget, day-of schedule with exclusive resources, preparation steps, and an execution checklist.
  4. **Devil's Advocate** + deterministic checks (`validateTaskGraph`, `validateSchedule`, `validateBudgetAllocations`) audit the plan.
  5. If issues are found, **Workhorse** revises and **Devil's Advocate** re-audits for up to **3 cycles** (`MAX_CORRECTION_CYCLES = 3`). If still failing, the event enters `requires_manual_review`.
- **Related Components**: `AgentControlCenterTab.tsx`, `orchestrator.ts`, `mastermind.ts`, `workhorse.ts`, `devilsAdvocate.ts`, `deterministicValidator.ts`
- **APIs & Models**: `POST /api/events/:id/plan`, `GET /api/events/:id/agents`, `GET /api/events/:id/executions`, `GET /api/events/:id/verification`, `POST /api/events/:id/verification/accept`; `Event`, `Task`, `Schedule`, `Budget`, `Risk`, `AgentExecution`

---

### 2. Interactive Agent Control Center (React Flow DAG + Manual Review)
- **Status**: **Implemented**
- **Description**: Visualizes the three-agent pipeline as draggable nodes with animated edges, cycle/duration telemetry, expandable execution logs, and an **Accept Manual Review** action when an event requires sign-off.
- **Purpose**: Give organizers full transparency and human-in-the-loop control over AI decisions.
- **User Workflow**: Open Event Workspace -> **AI Planning** tab -> click **Run Multi-Agent Planning** -> watch live Socket.IO updates -> inspect execution logs or click **Accept Manual Review** if flagged.
- **Related Components**: `AgentControlCenterTab.tsx`, `socket.ts`, `socketServer.ts`
- **APIs & Models**: `POST /api/events/:id/plan`, `POST /api/events/:id/verification/accept`; `AgentExecution`, `Event`

---

### 3. Multi-Step Event Creation & Lifecycle Management
- **Status**: **Implemented**
- **Description**: 4-step wizard supporting 9 event categories (`College festival`, `Workshop`, `Conference`, `Birthday`, `Wedding`, `Corporate event`, `Concert`, `Community event`, `Custom event`) with full CRUD and cascading deletion.
- **How It Works**: Creating an event initializes the `Event` document along with empty `Budget` (11 categories + emergency reserve) and `Schedule` containers so all workspace tabs work immediately. Updating core constraints (`budget`, `guestCount`, `date`, `startTime`, `endTime`, `isOutdoor`) on a verified event automatically flags it as `requires_manual_review`.
- **Related Components**: `CreateEventPage.tsx`, `DashboardPage.tsx`, `OverviewTab.tsx`, `eventRoutes.ts`
- **APIs & Models**: `POST /api/events`, `GET /api/events`, `GET /api/events/:id`, `PATCH /api/events/:id`, `DELETE /api/events/:id`; `Event`, `Budget`, `Schedule`

---

### 4. Schedule Management & Conflict Detection
- **Status**: **Implemented**
- **Description**: Interactive calendar (FullCalendar day/timegrid/list views) plus editable activity table with automatic backend conflict detection.
- **How It Works**: `validateSchedule` checks for invalid time ranges, main-event activities outside `[startTime, endTime]`, and overlapping activities on the same date that share `exclusiveResources` (case-insensitive).
- **Related Components**: `ScheduleTab.tsx`, `scheduleRoutes.ts`, `deterministicValidator.ts`
- **APIs & Models**: `GET /api/events/:id/schedule`, `PATCH /api/events/:id/schedule`, `POST /api/events/:id/schedule/validate`; `Schedule`

---

### 5. 11-Category Budget & Deterministic Optimizer
- **Status**: **Implemented**
- **Description**: Tracks `totalBudget`, `allocatedBudget`, `estimatedExpenses`, `actualExpenses`, `emergencyReserve`, itemized expenses, Recharts breakdowns, and a human-approved **Budget Optimizer**.
- **How It Works**: Silent budget overruns are rejected with HTTP 400. When over-allocated, `POST /api/events/:id/budget/optimize` computes a deterministic reduction proposal (`buildBudgetOptimizationProposal`) across flexible categories while preserving `Emergency reserve` and `Venue` when possible; the user must explicitly approve or reject the proposal.
- **Related Components**: `BudgetTab.tsx`, `budgetRoutes.ts`, `deterministicValidator.ts`
- **APIs & Models**: `GET /api/events/:id/budget`, `PATCH /api/events/:id/budget`, `POST /api/events/:id/budget/optimize`, `POST /api/events/:id/expenses`; `Budget`

---

### 6. Task Checklist & Dependency Tracking
- **Status**: **Implemented**
- **Description**: Combines Mastermind's dependency-linked tasks (`T1`, `T2`, ...) and manual tasks (`M-*`) with Workhorse's toggleable execution checklist.
- **Related Components**: `TasksTab.tsx`, `taskRoutes.ts`, `scheduleRoutes.ts`
- **APIs & Models**: `GET /api/events/:id/tasks`, `POST /api/events/:id/tasks`, `PATCH /api/events/:id/tasks/:taskId`, `PATCH /api/events/:id/checklist/:stepId`; `Task`, `Schedule`

---

### 7. Guest Registry & QR Check-In Protection
- **Status**: **Implemented**
- **Description**: Manages guest invitations, RSVP status, dietary/accessibility notes, unique QR invitation codes (`TS-<EVENT5>-<HEX8>`), and live check-in validation.
- **How It Works**: Submitting or scanning an `invitationId` checks `Guest.checkInStatus`. Duplicate check-ins are blocked with HTTP `409 Conflict` and the original `checkedInAt` timestamp.
- **Related Components**: `GuestsTab.tsx`, `guestRoutes.ts`
- **APIs & Models**: `GET /api/events/:id/guests`, `POST /api/events/:id/guests`, `PATCH /api/events/:id/guests/:guestId`, `POST /api/events/:id/guests/check-in`; `Guest`

---

### 8. Vendor Management
- **Status**: **Implemented**
- **Description**: Tracks vendors across 7 categories (`Venues`, `Catering`, `Decorators`, `Photographers`, `Sound and lighting`, `Transportation`, `Equipment rentals`) with contact details, quoted price, availability, and selection state.
- **Related Components**: `VendorsTab.tsx`, `vendorRoutes.ts`
- **APIs & Models**: `GET /api/events/:id/vendors`, `POST /api/events/:id/vendors`, `PATCH /api/events/:id/vendors/:vendorId`, `DELETE /api/events/:id/vendors/:vendorId`; `Vendor`

---

### 9. Risk Matrix & Live Weather Contingency
- **Status**: **Implemented**
- **Description**: Displays AI-identified and deterministic risks across 8 categories with probability/impact scores (`1–5`), severity filters, status updates (`open`, `mitigated`, `accepted`, `resolved`), and live Open-Meteo forecasts for outdoor events.
- **Related Components**: `RiskAnalysisTab.tsx`, `riskRoutes.ts`, `weatherService.ts`
- **APIs & Models**: `GET /api/events/:id/risks`, `PATCH /api/events/:id/risks/:riskId`, `GET /api/events/:id/weather`; `Risk`

---

### 10. Venue Digital Twin (2D Drag-and-Drop, 3D Preview & AI Layout Optimizer)
- **Status**: **Implemented**
- **Description**: Interactive 2D floor plan with draggable/resizable venue elements (`stage`, `seating`, `entrance`, `exit`, `emergency_exit`, `food_counter`, `equipment`), real-time crowd density (`m²/guest`) & overlap warnings, Three.js 3D preview, and an **Optimize with AI** button.
- **How It Works**: `optimizeVenueLayoutWithAI` calls Groq to propose layout dimensions and elements, then runs deterministic sanitization (`sanitizeAndFitLayout`) to eliminate all overlaps and meet target guest seating capacity.
- **Related Components**: `DigitalTwinTab.tsx`, `digitalTwinUtils.ts`, `layoutRoutes.ts`, `layoutOptimizer.ts`
- **APIs & Models**: `PATCH /api/events/:id` (`venueLayout`), `POST /api/events/:id/layout/optimize`; `Event`

---

### 11. What-If Simulation Lab
- **Status**: **Implemented**
- **Description**: Isolated sandbox to test modified `guestCount`, `budget`, `date`, `durationHours`, `location`, `isOutdoor`, catering, and resource constraints without mutating the live event until explicitly applied. Powered by a dedicated simulation model configured via `GROQ_SIMULATION_MODEL` (e.g., `qwen/qwen3.8-27b`, falling back to `GROQ_MODEL`).
- **How It Works**: Runs `RunSimulation` in `agent-runtime-rust`, stores typed `SimulationComparison` deltas (`budgetDelta`, `guestDelta`, `perGuestBudgetSimulated`, non-nil `warnings` array) in MongoDB, and only updates `Event`, `Budget`, and `Schedule` when the organizer clicks **Approve & Apply** (`POST .../apply`), which marks the simulation `approved` so it cannot be applied twice.
- **Related Components**: `SimulationTab.tsx`, `backend-go/internal/handlers/`, `agent-runtime-rust/src/orchestration/`
- **APIs & Models**: `POST /api/events/:id/simulations`, `GET /api/events/:id/simulations`, `GET /api/events/:id/simulations/:simulationId`, `POST /api/events/:id/simulations/:simulationId/apply`; `Simulation`

---

### 12. Comprehensive Reporting & Post-Event Analytics
- **Status**: **Implemented**
- **Description**: Exports verified event plans as multi-section PDFs (`jsPDF` + `jspdf-autotable`) and formula-injection-sanitized CSVs, plus captures post-event attendance, actual spend, delays, and ratings to generate automated recommendations.
- **Related Components**: `ReportsTab.tsx`, `OverviewTab.tsx`, `reportRoutes.ts`
- **APIs & Models**: `GET /api/events/:id/reports`, `POST /api/events/:id/reports/generate`, `POST /api/events/:id/post-event`, `GET /api/events/:id/activity`; `Event`, `ActivityLog`

---

### 13. Landing Page with Interactive 3D Robot, GhostFibers & DitherVeil
- **Status**: **Implemented**
- **Description**: Dark-mode-locked editorial landing page (`LandingPage.tsx`, theme toggle removed on landing only; dashboard retains full Light/Dark toggling) featuring a WebGL2 `<GhostFibers />` animated background, typewriter hero copy, optional background video with desktop mouse scrubbing, interactive event-type selection pills paired with a desktop-only transparent `<DitherVeil />` (`ogl`, `paperColor="#c2abd8"`), and a rigged 3D humanoid robot (`humanoid-robot.glb`) on desktop (`>= 768px`) whose `Head` bone smoothly tracks the cursor via React Three Fiber.
- **Related Components**: `LandingPage.tsx`, `GhostFibers.tsx`, `DitherVeil.tsx`, `InteractiveRobot.tsx`

---

### 14. Authentication, Demo Quick Login & Admin Console
- **Status**: **Implemented**
- **Description**: JWT (`HS256`, 24h expiry, `jti` revocation on logout) + bcrypt (`12` rounds) authentication, role-based access control (`admin`, `organizer`), optional seeded Demo Quick Login (`ENABLE_DEMO_LOGIN`), and an Admin Console (`/admin`) for platform metrics and user role updates.
- **Related Components**: `LoginPage.tsx`, `RegisterPage.tsx`, `AdminDashboardPage.tsx`, `authRoutes.ts`, `adminRoutes.ts`, `authService.ts`
- **APIs & Models**: `/api/auth/*`, `/api/admin/*`; `User`, `RevokedToken`

---

### 15. Password Reset Flow (`/forgot-password`)
- **Status**: **Partially Implemented**
- **Description**: Provides the `/forgot-password` form UI (`ForgotPasswordPage.tsx`), which records a local confirmation message in the browser and instructs self-hosted users without SMTP to contact their platform administrator.
- **Missing Piece**: No backend `/api/auth/forgot-password` endpoint, reset token persistence, or SMTP email delivery service exists yet.

---

### 16. Planned / Future Enhancements
- **Status**: **Planned**
- **Items**:
  - SMTP/email transport for password resets and automated guest QR invitation emails.
  - Socket.IO Redis adapter for horizontal multi-pod WebSocket fan-out without sticky sessions.
  - External vendor directory / live pricing APIs beyond user-provided quotes.
