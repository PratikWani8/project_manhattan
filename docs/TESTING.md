# Testing Guide

ThreeShots includes automated **backend integration/unit tests** and **frontend component/accessibility tests** powered by **Vitest**.

---

## 0. Go Backend, Rust Runtime & Cross-Language Tests

```bash
# Rust multi-agent orchestration runtime tests (10/10 passing)
cd agent-runtime-rust
cargo test

# Go backend unit & HTTP security/routing tests (5/5 passing)
cd backend-go
go build ./...
go test -v ./...

# Frontend typecheck (passing)
cd frontend
npm run typecheck

# Live Go -> Rust gRPC interop test (requires built Rust binary)
# Sets AGENT_RUNTIME_TEST_ADDR and AGENT_RUNTIME_TEST_TOKEN against running threeshots-agent-runtime
```

> **Note:** MongoDB live end-to-end CRUD tests against a running `mongod` instance were not executed in this environment because `mongod` is not installed locally; run them against Docker Compose (`docker compose up mongodb`) or a local MongoDB instance.

---

## 1. Testing Frameworks & Tools (Legacy Node & Frontend)

### Backend (`backend/package.json`)
- **Vitest (`^2.1.8`)** + **`@vitest/coverage-v8`**: Test runner and V8 coverage (`backend/vitest.config.ts`, `node` environment, `60s` timeout).
- **Supertest (`^7.0.0`)**: HTTP endpoint assertions against `createApp()`.
- **`mongodb-memory-server` (`^10.1.4`)**: Ephemeral in-memory MongoDB instance for isolated integration tests.
- **`socket.io-client` (`^4.8.4`)**: Real WebSocket authentication and room-authorization tests.

### Frontend (`frontend/package.json`)
- **Vitest (`^2.1.9`)** + **`@vitest/coverage-v8`**: Test runner (`frontend/vitest.config.ts`, `jsdom` environment, `30s` timeout).
- **React Testing Library (`@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`)**: DOM interaction and validation testing.
- **`axe-core` (`^4.14.1`)**: Automated WCAG accessibility audits across pages, themes, and workspace tabs.

---

## 2. Test Directory Structure

```text
backend/tests/
├── agents-and-orchestration.test.ts  # Mastermind/Workhorse/Devil's Advocate, groqClient retries/timeouts, layoutOptimizer, GROQ_PLANNING_API_KEY routing
├── security-and-api.test.ts          # JWT tampering/expiry, NoSQL injection, ObjectId 400s, workspace CRUD, logout revocation, Socket.IO auth, weatherService
└── threeshots.test.ts                # Auth/RBAC, cross-user isolation, schedule conflict detection, 3-cycle correction & manual review, budget/simulation/QR check-in

frontend/src/test/
├── setup.ts                          # jsdom + jest-dom + test mocks setup
├── app.test.tsx                      # Theme toggle, GLB robot Head bone loading, CSV/PDF sanitization, Landing, Login/Quick Login, Register, CreateEvent, Dashboard, Tasks, Budget, Simulation + axe-core
└── workspace.test.tsx                # ProtectedRoute, ForgotPassword, Overview, Guests/QR check-in, Vendors, Risks, Schedule, Reports, AdminDashboard, AgentControlCenter, DigitalTwin + axe-core
```

---

## 3. Running Tests & Quality Checks

### Backend Commands (`cd backend`)
```bash
npm test              # Run all Vitest suites (vitest run)
npm run test:coverage # Run tests with V8 coverage report
npm run typecheck     # TypeScript check (tsc --noEmit)
npm run lint          # ESLint (eslint src tests)
npm run format:check  # Prettier verification
```

### Frontend Commands (`cd frontend`)
```bash
npm test              # Run all Vitest suites (vitest run)
npm run test:coverage # Run tests with V8 coverage report
npm run typecheck     # TypeScript check (tsc --noEmit)
npm run lint          # ESLint including jsx-a11y (eslint src)
npm run format:check  # Prettier verification
```

---

## 4. Test Boundaries & Known Gaps

- **Mocked External APIs**: Backend agent tests inject deterministic `LLMTransport` mocks into `orchestrateEventPlan` and mock `fetch` for `groqClient` and `weatherService` so tests run offline without burning Groq quota.
- **No End-to-End Browser Suite**: There is no Playwright/Cypress E2E suite running a live browser against a live MongoDB + backend process; frontend and backend are tested in separate Vitest runs.
- **Live Cluster Verification**: Kubernetes manifests in `k8s/` have been validated with `kubectl kustomize k8s/`, not yet executed against a live cluster.
