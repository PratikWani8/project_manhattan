# Testing Guide

ThreeShots includes automated tests across the **Rust multi-agent runtime**, **Go backend**, and **React frontend**.

---

## 1. Running Tests

```bash
# Rust multi-agent orchestration runtime tests
cd agent-runtime-rust
cargo check --tests
cargo test

# Go backend build & unit/route tests
cd backend-go
go build ./...
go test -v ./...

# Frontend typecheck, unit, workflow & axe-core accessibility tests
cd frontend
npm run typecheck
npm test
npm run test:coverage
```

### Live Go ↔ Rust gRPC Interop Test
The Go backend includes `TestLiveGoToRustGRPCInterop`, which runs when `AGENT_RUNTIME_TEST_ADDR` (and optionally `AGENT_RUNTIME_TEST_TOKEN`) points to a running `threeshots-agent-runtime` instance.

---

## 2. Test Structure

```text
agent-runtime-rust/tests/
└── runtime_tests.rs          # Validators, state transitions, orchestration loops, cancellation & timeouts

backend-go/tests/             # Route/security tests & live Go <-> Rust gRPC interop test

frontend/src/test/
├── setup.ts                  # jsdom + jest-dom + test mocks setup
├── app.test.tsx              # Landing page, GLB robot, auth flows, CreateEvent, Dashboard, Tasks, Budget, Simulation + axe-core
├── error-pages.test.tsx      # Error page rendering & navigation
└── workspace.test.tsx        # ProtectedRoute, Overview, Guests/QR check-in, Vendors, Risks, Schedule, Reports, Admin, AgentControlCenter, DigitalTwin + axe-core
```

---

## 3. Frontend Quality Checks

```bash
cd frontend
npm run format:check
npm run lint
npm run typecheck
npm run build
npm run test:coverage
```

---

## 4. Test Boundaries & Known Notes

- **MongoDB Integration**: Full live CRUD tests require a running MongoDB 7 instance (`docker compose up mongodb` or local `mongod`).
- **Landing Page Theme Lock**: `LandingPage.tsx` intentionally omits `<ThemeToggle />` and locks dark mode to the landing page only; the legacy theme-toggle assertion in `app.test.tsx` reflects the earlier landing header.
- **WebGL in `jsdom`**: `<GhostFibers />` and `<DitherVeil />` safely guard WebGL2, `ResizeObserver`, and `IntersectionObserver` so `jsdom` tests render without crashing.
- **Kubernetes Manifests**: Validated with `kubectl kustomize k8s/`; verify against a live cluster before production rollout.
