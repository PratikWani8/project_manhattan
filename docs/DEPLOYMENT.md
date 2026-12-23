# Deployment Guide

ThreeShots includes production-ready containerization via **Docker Compose** (`docker-compose.yml`) and **Kubernetes** (`k8s/`).

---

## 1. Production Architecture

```text
Client Browser (HTTPS / WSS)
        │
        ▼
  Reverse Proxy / Ingress (Nginx)
   ├── /api/*        ──► Go Backend (Alpine, Gin + Socket.IO v4, :5000)
   ├── /socket.io/*  ──► Go Backend (:5000, WebSocket Upgrade)
   └── /*            ──► Frontend (Nginx 1.27 Alpine, React SPA + .glb, :80)
                                │
             ┌──────────────────┴──────────────────┐
             ▼                                     ▼
     MongoDB 7 (:27017)          Rust Agent Runtime (gRPC :50051, internal only)
                                                   │
                                                   ▼
                                         Groq API (api.groq.com)
```

*(Go also fetches weather forecasts directly from Open-Meteo. Rust has no public port mapping and is isolated on the `internal` Docker network / Kubernetes `ClusterIP`.)*

---

## 2. Production Prerequisites

- **Go 1.26+** & **Rust (stable)** (or Docker)
- **MongoDB 7** or managed MongoDB Atlas URI
- **Strong `JWT_SECRET`**: At least `32` characters
- **Groq API Key(s)**: `GROQ_API_KEY`, optional `GROQ_PLANNING_API_KEY`, and optional `GROQ_SIMULATION_MODEL`
- **CORS Allowlist**: `FRONTEND_URL` set to your exact production origin(s)
- **Demo Accounts**: Set `ENABLE_DEMO_LOGIN=false` in production unless demonstrating publicly

---

## 3. Option A: Docker Compose Deployment

`docker-compose.yml` orchestrates 4 services:
- `mongodb` (`mongo:7`)
- `agent-runtime` (`./agent-runtime-rust/Dockerfile`, internal network only)
- `backend` (`./backend-go/Dockerfile`, Go Gin + Socket.IO v4)
- `frontend` (`./frontend/Dockerfile`, Nginx serving React SPA & proxying `/api/` + `/socket.io/`)

```bash
cp .env.docker.example .env.docker
# Edit .env.docker with a strong >=32-char JWT_SECRET and Groq API keys
docker compose --env-file .env.docker up -d --build
```

Verify:
```bash
docker compose ps
curl http://localhost:8080/api/health
```

---

## 4. Option B: Kubernetes Deployment (`k8s/`)

See **[KUBERNETES.md](./KUBERNETES.md)** for full image-loading, secrets, Ingress, HPA, and rollback instructions.

Quick start:
```bash
docker build -t threeshots-agent-runtime:latest ./agent-runtime-rust
docker build -t threeshots-backend:latest ./backend-go
docker build --build-arg VITE_API_URL="" -t threeshots-frontend:latest ./frontend
cp k8s/secrets.example.yaml k8s/secrets.yaml
# Edit k8s/secrets.yaml with real credentials
kubectl apply -k k8s/
kubectl apply -f k8s/secrets.yaml
```

---

## 5. Verification Checklist

- `GET /api/health` returns `{ status: "ok", ... }`.
- Reverse proxies forward `Upgrade` and `Connection: upgrade` headers for `/socket.io/*` with `proxy_read_timeout >= 120s`.
- `agent-runtime` is reachable only inside the internal network / `ClusterIP`, never exposed directly to browsers.
- If scaling `backend` beyond 1 replica, enable sticky sessions on your Ingress/load balancer or add a Socket.IO Redis adapter.
