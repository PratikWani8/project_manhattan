# Security Architecture & Posture

This document distinguishes **implemented security controls** from **recommended enhancements**. No application can be guaranteed 100% immune to all threats; treat this as an accurate audit of the current codebase.

---

> **Polyglot Security Boundary:** In the Go + Rust architecture, the Rust gRPC runtime (`agent-runtime-rust/`) runs strictly on an internal network (`GRPC_ADDR=127.0.0.1:50051` locally, internal Docker network / Kubernetes `ClusterIP` in production) and is **never** exposed to browsers. Optional bearer token metadata authentication (`AGENT_RUNTIME_TOKEN`) secures internal Go ↔ Rust RPCs, Groq credentials reside solely in the Rust runtime (never in the frontend or Go backend containers), and Go enforces HS256 JWT + `revokedtokens` + event ownership checks on every HTTP endpoint and Socket.IO room join (`event:<eventId>`).

---

## 1. Implemented Security Controls

### Authentication & Session Management
- **Password Hashing**: `bcryptjs` with `12` salt rounds; `User.password` uses `select: false`.
- **JWT Hardening**: `HS256` algorithm pinned explicitly (`algorithms: ['HS256']`) during `jwt.verify` to prevent algorithm-confusion attacks; `24h` expiration.
- **Server-Side Logout Revocation**: Each JWT carries a `jti` UUID stored in `RevokedToken` on `POST /api/auth/logout`, enforced on both REST (`authenticate`) and Socket.IO handshakes.
- **Production Secret Gate**: `env.ts` refuses to boot in `NODE_ENV=production` if `JWT_SECRET` is missing, `< 32` characters, or still contains the placeholder string.

### Authorization & IDOR Prevention
- **Strict Ownership Middleware**: `verifyEventOwnership` (`eventOwnership.ts`) validates `:id` as a MongoDB `ObjectId` and enforces `event.ownerId.toString() === req.user.id` on every `/api/events/:id/*` route (including demo accounts and admins).
- **Socket.IO Room Isolation**: `socketServer.ts` authenticates the JWT in the handshake and verifies `event.ownerId === socket.data.userId` before allowing `join:event`.
- **Role-Based Access Control**: `/api/admin/*` requires `requireRole('admin')`, and admins cannot modify their own role (`400 Bad Request`).

### Input, Injection & API Hardening
- **NoSQL & Prototype Pollution Sanitization**: Global `sanitizeInput` middleware recursively strips keys starting with `$`, containing `.`, or matching `__proto__`, `constructor`, `prototype` from `req.body` and `req.query`.
- **Strict Schema Validation**: Every request body and query parameter is parsed via Zod schemas (`validators/schemas.ts`), rejecting unexpected types/ranges with `400`.
- **ObjectId Validation**: `validateObjectIdParam` validates nested IDs (`taskId`, `guestId`, `vendorId`, `riskId`, `simulationId`, `userId`) before database queries.
- **HTTP Security Headers**: `helmet` (with `crossOriginResourcePolicy: 'same-origin'`, `referrerPolicy: 'strict-origin-when-cross-origin'`), `app.disable('x-powered-by')`, and `express.json({ limit: '2mb' })`.
- **CORS Allowlist**: Configured from `FRONTEND_URL` (comma-separated) with `credentials: true` across both Express and Socket.IO.
- **Rate Limiting**: `authLimiter` (60 / 15 min), `apiLimiter` (240 / 1 min), and `orchestrationLimiter` (25 / 5 min), bypassed only when `NODE_ENV=test`.
- **CSV & PDF Export Sanitization**: `ReportsTab.tsx` neutralizes CSV formula injection (`=`, `+`, `-`, `@`) and strips control characters before PDF rendering.

### AI & Orchestration Security
- **Prompt Injection Delimiters**: Untrusted event fields are wrapped in `<event_data>` / `<untrusted_event_context>` tags with explicit system instructions ignoring embedded commands.
- **Structured Output Validation**: All agent outputs are parsed with Zod schemas; invalid outputs trigger bounded retries rather than unsanitized persistence.
- **Bounded Loops & Concurrency Locks**: Max `3` correction cycles (`MAX_CORRECTION_CYCLES = 3`), `60s` Groq request timeout, and atomic `verificationStatus: { $ne: 'in_progress' }` lock.
- **Human-in-the-Loop**: Manual review acceptance (`POST /api/events/:id/verification/accept`), Budget Optimizer approval, and Simulation application all require explicit user action.

---

## 2. Known Limitations & Recommended Improvements

| Area | Current State | Recommended Production Improvement |
|---|---|---|
| **CSP Header** | `helmet({ contentSecurityPolicy: false })` | Enable a tailored CSP allowing Three.js/Vite assets and `wss:`/`https:` API origins. |
| **Password Reset** | `/forgot-password` is UI-only (no SMTP backend) | Implement signed, expiring single-use reset tokens delivered over authenticated SMTP. |
| **JWT Storage** | Stored in `localStorage` / `sessionStorage` (`api.ts`) | Consider migrating to `HttpOnly; Secure; SameSite=Lax` cookies if XSS risk surface grows. |
| **Demo Quick Login** | Disabled in `production` unless `ENABLE_DEMO_LOGIN=true` | Keep `ENABLE_DEMO_LOGIN=false` in production deployments. |
| **Secrets Management** | `.env` / Kubernetes `Secret` template | Use a cloud KMS, External Secrets Operator, or Vault in production. |
