# Changelog

All notable changes verified in the ThreeShots repository are documented in this file. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

---

## [Unreleased]

### Added
- **Polyglot Go Backend + Rust Multi-Agent Runtime (`backend-go/`, `agent-runtime-rust/`)**: Replaced the runtime path with a Go (Gin + official MongoDB driver + Socket.IO v4 gateway) backend communicating over internal gRPC (`threeshots.agent.v1`) with a Tokio + Tonic Rust multi-agent orchestration runtime. Legacy Node.js/Express `backend/` is retained temporarily as a migration reference.
- **Dedicated Simulation Model Config (`agent-runtime-rust/.env.example`)**: Added `GROQ_SIMULATION_MODEL` (e.g., `qwen/qwen3.8-27b`) so What-If Simulation can use its own Groq model via environment variable without altering other features.
- **Landing Page `<GhostFibers />` & `<DitherVeil />` (`frontend/src/components/`, `LandingPage.tsx`)**: Added WebGL2 `<GhostFibers />` background strictly on the landing page, and a desktop-only transparent `<DitherVeil />` (`ogl`, `paperColor="#c2abd8"`) on the right of the Interactive Scope Preview (`#event-types`) section.
- **Kubernetes Deployment (`k8s/`, `docs/KUBERNETES.md`)**: Namespace, ConfigMap, Secrets template, MongoDB `PersistentVolumeClaim`/`Deployment`/`ClusterIP Service`, internal `agent-runtime` `Deployment`/`Service`, non-root backend `Deployment`/`Service`, frontend `Deployment`/`Service`, NGINX `Ingress` (with WebSocket and optional TLS annotations), `HorizontalPodAutoscaler` for `backend` and `frontend`, and Kustomize entrypoint.
- **Docker Containerization (`docker-compose.yml`, `agent-runtime-rust/Dockerfile`, `backend-go/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf`)**: Multi-stage production builds, Nginx reverse proxy for `/api/` and `/socket.io/`, and `.env.docker.example`.
- **Interactive 3D Hero & Landing Redesign (`LandingPage.tsx`, `InteractiveRobot.tsx`)**: Rigged `.glb` humanoid robot with independent `Head`-bone cursor tracking (desktop only), typewriter hero copy, background video mouse scrubbing, and interactive event-category pills.
- **Digital Twin & AI Layout Optimizer (`DigitalTwinTab.tsx`, `layoutOptimizer.ts`, `layoutRoutes.ts`)**: Draggable 2D floor planner, 3D venue preview, crowd density & overlap diagnostics, and deterministic + AI layout optimization.
- **Multi-Agent Control Center Enhancements (`AgentControlCenterTab.tsx`)**: Draggable React Flow agent nodes, left-aligned zoom/lock controls, and **Accept Manual Review** workflow (`POST /api/events/:id/verification/accept`).
- **Dedicated Planning API Key (`env.ts`, `groqClient.ts`)**: `GROQ_PLANNING_API_KEY` support isolating multi-agent planning quota from general AI features (`GROQ_API_KEY`).

### Changed
- **Landing Page Theme Scoping (`LandingPage.tsx`)**: Locked only the landing page to dark mode (scoped `.dark` class on root container + `lightMode={false}` on `<GhostFibers />`) and removed `<ThemeToggle />` from the landing header only; dashboard and workspace keep Light/Dark toggling.
- **AI Orchestration Resilience (`groqClient.ts`, `orchestrator.ts`)**: Configurable `GROQ_MODEL` (default `openai/gpt-oss-120b`), `429` retry-after backoff, `400 json_validate_failed` fallback, and atomic concurrency lock preventing duplicate planning runs.
- **Frontend Theme & Accessibility**: Light Mode default with Dark Mode toggle (`useTheme.tsx`) across app/dashboard views, `axe-core` WCAG automated tests, and `MotionConfig reducedMotion="user"`.

### Fixed
- **Simulation Tab BSON Decoding Crash (`backend-go/internal/database/mongo.go`, `models/`, `SimulationTab.tsx`)**: Registered `bsontype.EmbeddedDocument -> bson.M` in Go's MongoDB registry, typed `SimulationComparison` with a non-nil `Warnings` slice, and added a defensive `Array.isArray(sim.comparison.warnings)` guard in `SimulationTab.tsx`.
- **Windows Launcher Script (`start-all.ps1`)**: Resolved `cargo.exe`/`go.exe` paths and fixed PowerShell 5.1 nested quoting when launching all services.
- **Schedule & Budget Determinism (`deterministicValidator.ts`)**: Enforced exclusive-resource overlap checks, out-of-window activity detection, and human-approved budget optimization proposals.
- **CSV & PDF Export Safety (`ReportsTab.tsx`)**: Neutralized spreadsheet formula injection and stripped unsafe control characters before PDF generation.

### Security
- **JWT Revocation & IDOR Protection (`RevokedToken.ts`, `auth.ts`, `eventOwnership.ts`, `socketServer.ts`)**: Added `jti`-based logout revocation across REST and Socket.IO, strict per-event `ownerId` checks, `sanitizeInput` NoSQL/prototype-pollution stripping, `helmet`, `cors`, and tiered `express-rate-limit` rules.
- **Git Secret Hygiene (`.gitignore`)**: Ignored `.env.docker` and `k8s/secrets.yaml`.
