# Project Overview

**ThreeShots** is an AI multi-agent event intelligence and operations platform (*"Three Agents. One Perfectly Planned Event."*). Rather than relying on a single-turn LLM prompt or static checklist, ThreeShots coordinates three specialized server-side AI agents—**Mastermind**, **Workhorse**, and **Devil's Advocate**—paired with deterministic backend validation, real-time Socket.IO telemetry, and full event workspace tooling.

---

## 1. Problem Statement

Event planning involves tightly coupled constraints across budgets, timelines, shared exclusive resources (stages, AV rigs, venues), guest capacity, vendor logistics, and weather contingencies. Traditional event tools act as passive spreadsheets, while generic AI chat interfaces suffer from:

- **Unchecked hallucinations**: AI-generated schedules overlap on exclusive resources or fall outside venue hours.
- **Budget overruns**: Line items silently exceed total available funds or omit emergency reserves.
- **No independent verification**: Single-pass outputs are neither audited nor corrected before reaching organizers.
- **Disconnected execution**: Planning outputs remain text blobs rather than persisted tasks, budgets, guest QR codes, and floor layouts.

---

## 2. Proposed Solution

ThreeShots uses a **polyglot architecture** pairing a **Go** application backend (`backend-go/`) with a dedicated **Rust** multi-agent orchestration runtime (`agent-runtime-rust/`) over internal gRPC + Protocol Buffers (with the legacy Node.js backend retained temporarily as a migration reference):

1. **Mastermind (Strategic Planner)** decomposes requirements into a dependency-aware task DAG, assigns priorities and owner roles, and establishes an execution strategy.
2. **Workhorse (Execution Specialist)** translates the strategy into an 11-category budget allocation, a time-slotted schedule with exclusive-resource tags, a role-assigned execution checklist, and preparation steps.
3. **Devil's Advocate (Independent Auditor)** audits the complete plan alongside deterministic backend checks (`validateTaskGraph`, `validateSchedule`, `validateBudgetAllocations`), rejecting flawed plans and feeding actionable correction instructions back to **Workhorse** for up to **3 correction cycles**.

All validated artifacts are persisted in MongoDB and surfaced in a multi-tab Event Workspace featuring a 2D/3D Venue Digital Twin, What-If Simulation Lab, QR guest check-in, risk matrix, and PDF/CSV reporting.

---

## 3. Project Objectives

- Enforce **genuine multi-agent separation** with distinct system prompts, Zod-validated structured JSON outputs, and bounded correction loops.
- Combine **LLM reasoning with deterministic backend verification** so schedule overlaps, dependency cycles, and budget overruns are caught mathematically.
- Provide **real-time observability** over agent thinking, execution, review, and correction loops via Socket.IO.
- Maintain **strict multi-tenant isolation** and security hygiene (JWT revocation, ownership middleware, input sanitization, rate limiting).
- Deliver a **production-ready SaaS interface** with Light/Dark theme support, accessible WCAG-checked UI, and containerized Docker/Kubernetes deployment options.

---

## 4. Target Audience

- **Event Organizers & Coordinators**: Teams planning conferences, college festivals, workshops, concerts, weddings, corporate events, and community gatherings.
- **Operations & Venue Managers**: Staff needing resource conflict detection, venue capacity modeling, and check-in tracking.
- **Platform Administrators**: Operators monitoring system-wide event counts, user roles, and AI execution metrics.
- **Technical Evaluators & Hackathon Judges**: Reviewers inspecting end-to-end multi-agent orchestration, verification guarantees, and full-stack engineering.

---

## 5. Core Capabilities

- **3-Agent Orchestration Loop**: Mastermind -> Workhorse -> Devil's Advocate with up to 3 automatic correction cycles and explicit manual-review escalation (`requires_manual_review`) when issues persist.
- **Deterministic Validation Engine**: 3-color DFS task-cycle detection, schedule window & exclusive-resource overlap checks, and 11-category budget arithmetic enforcement.
- **Interactive Event Workspace (11 Tabs)**: Overview, AI Planning (React Flow DAG + execution logs), Schedule (FullCalendar + inline editing), Budget (Recharts + Budget Optimizer), Tasks (checklist + dependencies), Guests (QR passes + duplicate-blocked check-in), Vendors, Risk Analysis, Digital Twin (2D drag-and-drop + 3D preview + AI layout optimizer), Simulation Lab (what-if constraint sandbox), and Reports (jsPDF + sanitized CSV + post-event analytics).
- **Live Weather Contingency**: Open-Meteo geocoding and 16-day daily forecast integration for outdoor events.
- **Role-Based Platform & Admin Console**: Organizer accounts, Demo Quick Login (`ENABLE_DEMO_LOGIN`), and an Admin Console (`/admin`) for platform metrics and role management.

---

## 6. Real-World Applications

- **Technical Conferences & Workshops**: Multi-track scheduling, AV resource deconfliction, and speaker/attendee check-in.
- **Concerts & College Festivals**: High-density crowd capacity planning in the Digital Twin, emergency exit placement, and weather contingency planning.
- **Corporate Events & Weddings**: Strict 11-category budget enforcement with emergency reserve protection and vendor quote tracking.

---

## 7. Project Scope

**In Scope:**
- Full-stack React + Vite + TypeScript frontend and Express + TypeScript + MongoDB backend.
- Server-side Groq LLM integration with structured JSON validation (`zod`) and fallback handling.
- Containerized deployment via Docker Compose and Kubernetes (`k8s/`).
- Automated unit, integration, security, and accessibility tests (`vitest`, `supertest`, `axe-core`).

**Out of Scope (Current Release):**
- Native mobile apps (responsive web app is provided instead).
- Automated outbound email/SMTP delivery for password resets or guest invitations.
- Payment gateway / Stripe billing integration.
- Multi-pod Socket.IO Redis adapter (documented as a production scaling recommendation in [DEPLOYMENT.md](./DEPLOYMENT.md) and [KUBERNETES.md](./KUBERNETES.md)).

---

## 8. Current Limitations

- **Password Reset Delivery**: The `/forgot-password` page records a UI confirmation message only; no SMTP server or backend password-reset token endpoint is implemented.
- **Weather Forecast Horizon**: Open-Meteo forecasts are available up to 16 days ahead; events further in the future return an explicit unavailable notice rather than fabricated weather data.
- **Groq Rate Limits**: Free/on-demand Groq tiers enforce tokens-per-minute (TPM) limits. ThreeShots supports splitting planning traffic onto `GROQ_PLANNING_API_KEY` and retries HTTP 429 responses automatically, but very high concurrency can still hit rate limits.
- **Single-Node Socket.IO State**: Socket.IO rooms operate in-memory on a single backend instance unless sticky sessions or a Redis adapter are configured in multi-replica deployments.
