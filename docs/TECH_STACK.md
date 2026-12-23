# Technology Stack

All technologies listed below are verified directly against `backend-go/go.mod`, `agent-runtime-rust/Cargo.toml`, `frontend/package.json`, `docker-compose.yml`, and `k8s/`. Legacy Node.js/Express reference packages remain in `backend/package.json`.

---

## 1. Programming Languages

| Technology | Version | Purpose & Where Used |
|---|---|---|
| **TypeScript** | `^5.7.2` | Static typing across `frontend/src/` (and legacy reference `backend/src/`). |
| **Go** | `1.26.0` | Main HTTP/REST backend, MongoDB persistence, auth/RBAC, Socket.IO v4 gateway, and gRPC client (`backend-go/`). |
| **Rust** | Stable | Dedicated multi-agent orchestration runtime, deterministic validators, and Groq API client (`agent-runtime-rust/`). |
| **JavaScript (ESM)** | ES2022+ | Runtime module format (`"type": "module"` in both `backend` and `frontend`) and config files (`eslint.config.mjs`, `tailwind.config.js`). |
| **CSS / HTML5** | — | CSS custom properties theme tokens (`frontend/src/index.css`) and SPA shell (`frontend/index.html`). |

---

## 2. Frontend Frameworks & Libraries

| Technology | Version | Purpose & Where Used |
|---|---|---|
| **React** | `^18.3.1` | Component UI library across all pages and workspace tabs. |
| **React Router (`react-router-dom`)** | `^7.18.7` | Client-side routing and `ProtectedRoute` guards (`frontend/src/App.tsx`). |
| **TanStack Query (`@tanstack/react-query`)** | `^5.62.0` | API caching, query invalidation, loading/error states across Dashboard, Admin, and Workspace. |
| **Tailwind CSS** | `^3.4.17` | Utility-first styling with CSS-variable semantic color tokens (`frontend/tailwind.config.js`). |
| **Framer Motion** | `^11.15.0` | Page transitions, pill animations, mobile menu overlay, and `MotionConfig reducedMotion="user"`. |
| **Lucide React** | `^0.468.0` | Consistent UI iconography. |
| **React Hook Form + `@hookform/resolvers`** | `^7.54.0` / `^7.0.12` | Multi-step event creation and form state management (`CreateEventPage.tsx`). |
| **Zod** | `^4.6.7` | Client-side form validation schemas matching backend contracts. |
| **FullCalendar (`@fullcalendar/*`)** | `^6.1.15` | DayGrid, TimeGrid, List, and interactive drag/click scheduling in `ScheduleTab.tsx`. |
| **React Flow (`@xyflow/react`)** | `^12.3.5` | Draggable 3-agent orchestration DAG with zoom/lock controls in `AgentControlCenterTab.tsx`. |
| **Recharts** | `^2.15.0` | Budget allocation vs. actual spend charts and post-event analytics visualizations. |
| **Three.js + React Three Fiber + Drei** | `^0.170.0` / `^8.17.10` / `^9.117.3` | Rigged 3D humanoid robot (`InteractiveRobot.tsx`) and Digital Twin 3D venue preview (`DigitalTwinTab.tsx`). |
| **`ogl`** | `^1.0.11` | WebGL2 renderer backing the transparent `<DitherVeil />` component on the desktop landing page (`DitherVeil.tsx`). |
| **jsPDF + `jspdf-autotable`** | `^4.2.1` / `^5.0.9` | Client-side multi-section PDF report generation (`ReportsTab.tsx`). |
| **`qrcode.react`** | `^4.2.0` | Renders scannable QR codes for guest `invitationId` passes (`GuestsTab.tsx`). |
| **`socket.io-client`** | `^4.8.1` | Authenticated real-time event room updates (`frontend/src/services/socket.ts`). |
| **`date-fns`** | `^4.1.0` | Date formatting and duration calculations (`frontend/src/utils/format.ts`). |

---

## 3. Backend & Multi-Agent Runtime Libraries

### Go Backend (`backend-go/go.mod`)

| Technology | Version | Purpose & Where Used |
|---|---|---|
| **Gin (`github.com/gin-gonic/gin`)** | `v1.10.0` | HTTP routing, middleware pipeline, and JSON responses. |
| **Socket.IO (`github.com/zishang520/socket.io/servers/socket/v3`)** | `v3.0.0` | Socket.IO v4-compatible WebSocket server and `event:<id>` rooms. |
| **MongoDB Go Driver (`go.mongodb.org/mongo-driver`)** | `v1.17.3` | Persistence with custom `bsontype.EmbeddedDocument -> bson.M` registry. |
| **`google.golang.org/grpc` & `protobuf`** | `v1.71.0` / `v1.36.5` | Internal gRPC client to `agent-runtime-rust` (`proto/agentv1`). |
| **`golang-jwt/jwt/v5` & `golang.org/x/crypto`** | `v5.2.2` / `v0.50.0` | `HS256` JWT signing/verification and `bcrypt` password hashing. |
| **`github.com/joho/godotenv`** | `v1.5.1` | Loads `.env` during local development. |

### Rust Agent Runtime (`agent-runtime-rust/`)

| Technology | Purpose & Where Used |
|---|---|
| **Tokio** | Async task runtime, channels, timeouts, and cancellation. |
| **Tonic (`0.12`) & Prost (`0.13`)** | Internal gRPC server (`threeshots.agent.v1.AgentRuntimeService`) and Protobuf codegen. |
| **Reqwest (Rustls)** | Async HTTPS client for Groq Chat Completions API. |
| **Serde / `serde_json` / Thiserror / Tracing / UUID** | Structured JSON contracts, typed errors, structured logging, and execution IDs. |

---

## 4. Database Technologies

| Technology | Version | Purpose & Where Used |
|---|---|---|
| **MongoDB** | 7 (`mongo:7` in Docker/K8s) | Primary document database storing users, events, plans, logs, and revoked tokens. |
| **Mongoose** | `^9.13.3` | Schema definitions, validation, indexes, and TTL token expiration (`backend/src/models/`). |

---

## 5. AI & External Services

| Technology / Service | Purpose & Where Used |
|---|---|
| **Groq API (`api.groq.com`)** | OpenAI-compatible chat completions endpoint called from `agent-runtime-rust/src/groq/` with `GROQ_MODEL` (default `openai/gpt-oss-120b`) for planning/layout and `GROQ_SIMULATION_MODEL` (e.g., `qwen/qwen3.8-27b`, falling back to `GROQ_MODEL`) for What-If simulations. |
| **Open-Meteo API** | Free geocoding and 16-day daily weather forecast API (`backend-go/internal/services/`) for outdoor events. |

---

## 6. Authentication & Security Technologies

| Technology | Version | Purpose & Where Used |
|---|---|---|
| **`bcryptjs`** | `^2.4.3` | Password hashing (`12` salt rounds) and verification (`authService.ts`, `seed.ts`). |
| **`jsonwebtoken`** | `^9.0.2` | `HS256` JWT signing (24h expiry, unique `jti`) and verification (`auth.ts`, `socketServer.ts`). |
| **`helmet`** | `^8.0.0` | HTTP security headers (`backend/src/app.ts`). |
| **`cors`** | `^2.8.5` | Origin allowlist parsed from `FRONTEND_URL` (`app.ts`, `socketServer.ts`). |
| **`express-rate-limit`** | `^7.5.0` | Tiered rate limits for `/api`, `/api/auth`, and AI orchestration (`rateLimiter.ts`). |

---

## 7. Development, Testing & Build Tools

| Tool | Purpose & Where Used |
|---|---|
| **Vite (`^6.0.5`)** | Frontend dev server and production bundler (`frontend/vite.config.ts`). |
| **TSX (`^4.19.2`)** | TypeScript watch execution (`npm run dev`) and seed script runner (`backend/package.json`). |
| **Vitest (`^2.1.x`) + `@vitest/coverage-v8`** | Unit and integration test runner + V8 coverage for both backend and frontend. |
| **Supertest (`^7.0.0`) & `mongodb-memory-server` (`^10.1.4`)** | In-memory MongoDB HTTP/Socket.IO integration tests (`backend/tests/`). |
| **React Testing Library + `jsdom` + `axe-core`** | Component testing and automated WCAG accessibility audits (`frontend/src/test/`). |
| **ESLint (`^9.39.5`) + Prettier (`^3.10.2`)** | Static analysis (`eslint-plugin-jsx-a11y`, `typescript-eslint`) and code formatting. |

---

## 8. Deployment & Infrastructure

| Tool | Purpose & Where Used |
|---|---|
| **Docker & Docker Compose** | Multi-stage backend/frontend builds (`backend/Dockerfile`, `frontend/Dockerfile`) and 3-service local stack (`docker-compose.yml`). |
| **Nginx (`nginx:1.27-alpine`)** | Serves built SPA assets and proxies `/api/` and `/socket.io/` (`frontend/nginx.conf`). |
| **Kubernetes + Kustomize** | Production-ready manifests in `k8s/` with Ingress, HPA, PVC, ConfigMap, and Secrets template. |
