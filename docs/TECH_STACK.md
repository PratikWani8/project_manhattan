# Technology Stack

All technologies listed below are verified directly against `backend/package.json`, `frontend/package.json`, `docker-compose.yml`, and `k8s/`.

---

## 1. Programming Languages

| Technology | Version | Purpose & Where Used |
|---|---|---|
| **TypeScript** | `^5.7.2` | End-to-end static typing across `backend/src/` and `frontend/src/`. |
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
| **jsPDF + `jspdf-autotable`** | `^4.2.1` / `^5.0.9` | Client-side multi-section PDF report generation (`ReportsTab.tsx`). |
| **`qrcode.react`** | `^4.2.0` | Renders scannable QR codes for guest `invitationId` passes (`GuestsTab.tsx`). |
| **`socket.io-client`** | `^4.8.1` | Authenticated real-time event room updates (`frontend/src/services/socket.ts`). |
| **`date-fns`** | `^4.1.0` | Date formatting and duration calculations (`frontend/src/utils/format.ts`). |

---

## 3. Backend Frameworks & Libraries

| Technology | Version | Purpose & Where Used |
|---|---|---|
| **Node.js** | 20+ (Docker uses `node:20-alpine`) | Backend JavaScript runtime. |
| **Express (`express`)** | `^4.21.2` | REST API routing, middleware pipeline, and error handling (`backend/src/app.ts`). |
| **Socket.IO (`socket.io`)** | `^4.8.1` | Authenticated WebSocket server and `event:<id>` room broadcasting (`backend/src/sockets/socketServer.ts`). |
| **Zod** | `^4.6.7` | Request validation, environment schema validation (`env.ts`), and LLM output parsing. |
| **`date-fns`** | `^4.1.0` | Multi-day preparation date calculations in `orchestrator.ts` and `seed.ts`. |
| **`dotenv`** | `^16.4.7` | Loads `.env` variables during local development (`backend/src/config/env.ts`). |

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
| **Groq API (`api.groq.com`)** | OpenAI-compatible chat completions endpoint used by `groqClient.ts` with configurable `GROQ_MODEL` (default `openai/gpt-oss-120b`). |
| **Open-Meteo API** | Free geocoding and 16-day daily weather forecast API (`backend/src/services/weatherService.ts`) for outdoor events. |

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
