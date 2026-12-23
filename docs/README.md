# ThreeShots Documentation

Welcome to the **ThreeShots** technical documentation—*Three Agents. One Perfectly Planned Event.*

ThreeShots is an AI multi-agent event intelligence and management platform built with React, TypeScript, a **Go** backend (`backend-go/`), a **Rust** multi-agent gRPC runtime (`agent-runtime-rust/`), MongoDB, Socket.IO v4, and Groq LLM orchestration.

---

## Recommended Reading Order for New Developers

1. **[Project Overview](./PROJECT_OVERVIEW.md)** — Problem statement, objectives, capabilities, and scope.
2. **[Tech Stack](./TECH_STACK.md)** — Exact frameworks, libraries, and tools across frontend and backend.
3. **[System Architecture](./SYSTEM_ARCHITECTURE.md)** — High-level component architecture and multi-agent pipeline.
4. **[Installation Guide](./INSTALLATION.md)** — Local environment setup, seeding, and startup commands.
5. **[Database Schema](./DATABASE_SCHEMA.md)** — All 12 Mongoose collections, indexes, and ER diagram.
6. **[API Documentation](./API_DOCUMENTATION.md)** — Every REST endpoint, auth requirement, and payload format.

---

## Documentation Index by Category

### Architecture & Product
| Document | Description |
|---|---|
| [PROJECT_OVERVIEW.md](./PROJECT_OVERVIEW.md) | Vision, problem statement, objectives, target audience, and current limitations. |
| [FEATURES.md](./FEATURES.md) | Complete feature catalog with implementation status (`Implemented`, `Partially Implemented`, `Planned`). |
| [SYSTEM_ARCHITECTURE.md](./SYSTEM_ARCHITECTURE.md) | 3-tier architecture, multi-agent orchestration loop, and Mermaid system diagrams. |
| [DATA_FLOW.md](./DATA_FLOW.md) | End-to-end request, Socket.IO real-time orchestration, simulation, and layout data flows. |
| [TECH_STACK.md](./TECH_STACK.md) | Verified dependencies, versions, and purpose across frontend, backend, database, and DevOps. |

### Engineering & Reference
| Document | Description |
|---|---|
| [FRONTEND_DOCUMENTATION.md](./FRONTEND_DOCUMENTATION.md) | React routing, TanStack Query, `GhostFibers` / `DitherVeil` landing visuals, 11 workspace tabs, theming, and accessibility. |
| [BACKEND_DOCUMENTATION.md](./BACKEND_DOCUMENTATION.md) | Go backend, Rust gRPC orchestration runtime, deterministic validators, and legacy Express reference. |
| [DATABASE_SCHEMA.md](./DATABASE_SCHEMA.md) | Mongoose schemas, field constraints, indexes, and ER diagram. |
| [API_DOCUMENTATION.md](./API_DOCUMENTATION.md) | REST endpoints for auth, dashboard, events, workspace modules, and admin console. |

### Security, Auth & Quality
| Document | Description |
|---|---|
| [AUTHENTICATION.md](./AUTHENTICATION.md) | Registration, bcrypt hashing, `HS256` JWTs, `RevokedToken` logout, demo login, and RBAC. |
| [SECURITY.md](./SECURITY.md) | Implemented security controls (IDOR, NoSQL sanitization, AI prompt isolation) and recommendations. |
| [TESTING.md](./TESTING.md) | Vitest, Supertest, `mongodb-memory-server`, React Testing Library, and `axe-core` suites. |

### Operations & Release
| Document | Description |
|---|---|
| [INSTALLATION.md](./INSTALLATION.md) | Prerequisites, environment configuration, seeding, and local dev/prod commands. |
| [DEPLOYMENT.md](./DEPLOYMENT.md) | Docker Compose, Kubernetes overview, standalone PaaS guidance, and production checklist. |
| [KUBERNETES.md](./KUBERNETES.md) | Detailed Kubernetes & Kustomize guide (`k8s/`, Ingress, HPA, PVC, rollbacks). |
| [TROUBLESHOOTING.md](./TROUBLESHOOTING.md) | Solutions for startup, MongoDB, auth, CORS, Groq rate limits, and build errors. |
| [CHANGELOG.md](./CHANGELOG.md) | Verified change log of implemented features, fixes, and security updates. |
