# Deployment Guide

ThreeShots includes production-ready containerization via **Docker Compose** (`docker-compose.yml`) and **Kubernetes** (`k8s/`). No cloud hosting provider config (such as `vercel.json` or `render.yaml`) is committed; standalone cloud deployment steps below are labeled as recommended approaches.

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

- **Node.js 20+** (if building outside Docker)
- **MongoDB 7** or managed MongoDB Atlas URI
- **Strong `JWT_SECRET`**: At least `32` characters (`env.ts` blocks startup in `NODE_ENV=production` otherwise)
- **Groq API Key(s)**: `GROQ_API_KEY` and optional dedicated `GROQ_PLANNING_API_KEY`
- **CORS Allowlist**: `FRONTEND_URL` set to your exact production origin(s), e.g. `https://threeshots.example.com`
- **Demo Accounts**: Set `ENABLE_DEMO_LOGIN=false` in production unless demonstrating publicly

---

## 3. Option A: Docker Compose Deployment (Included)

`docker-compose.yml` orchestrates `mongodb` (`mongo:7`), `backend` (`./backend/Dockerfile`), and `frontend` (`./frontend/Dockerfile`).

### 1. Configure Environment
```bash
cp .env.docker.example .env.docker
```
Set strong values for `JWT_SECRET`, `GROQ_API_KEY`, `GROQ_PLANNING_API_KEY`, and `FRONTEND_URL` (e.g. `http://localhost:8080` or your domain).

### 2. Build & Start
```bash
docker compose --env-file .env.docker up -d --build
```

- `frontend` builds with `VITE_API_URL=""` so `frontend/nginx.conf` proxies `/api/` and `/socket.io/` to `http://backend:5000`.
- `backend` runs `node dist/index.js` as non-root `USER node` and exposes `/api/health`.
- `mongodb` persists data in the `mongo_data` Docker volume.

### 3. Verify
```bash
docker compose ps
curl http://localhost:8080/api/health
```

---

## 4. Option B: Kubernetes Deployment (Included)

Complete Kustomize manifests live in `k8s/`. See **[KUBERNETES.md](./KUBERNETES.md)** for full image-loading, secrets, Ingress, HPA, and rollback instructions.

Quick start:
```bash
docker build -t threeshots-backend:latest ./backend
docker build --build-arg VITE_API_URL="" -t threeshots-frontend:latest ./frontend
cp k8s/secrets.example.yaml k8s/secrets.yaml
# Edit k8s/secrets.yaml with real credentials
kubectl apply -k k8s/
kubectl apply -f k8s/secrets.yaml
```

---

## 5. Option C: Standalone Cloud / PaaS Deployment (Recommended Approach)

If deploying without Docker/Kubernetes (e.g., Render/Railway/Fly.io for backend + Vercel/Cloudflare Pages for frontend + MongoDB Atlas):

1. **Database**: Provision a MongoDB Atlas cluster and copy its `mongodb+srv://...` URI.
2. **Backend**:
   - Build command: `npm install && npm run build` (inside `backend/`)
   - Start command: `npm run start` (`node dist/index.js`)
   - Set `NODE_ENV=production`, `PORT`, `MONGODB_URI`, `JWT_SECRET` (>= 32 chars), `GROQ_API_KEY`, `GROQ_PLANNING_API_KEY`, `GROQ_MODEL`, `FRONTEND_URL=https://<your-frontend-domain>`, `ENABLE_DEMO_LOGIN=false`.
3. **Frontend**:
   - Build command: `npm install && npm run build` (inside `frontend/`)
   - Output directory: `frontend/dist`
   - Set `VITE_API_URL=https://<your-backend-domain>` at build time, and configure SPA rewrite rules so unknown paths fall back to `/index.html`.

---

## 6. Common Deployment Verification & Issues

- **Health Check**: `GET /api/health` returns `{ status: "ok", aiConfigured: true }`.
- **WebSocket / Socket.IO**: Ensure reverse proxies forward `Upgrade` and `Connection: upgrade` headers and allow `proxy_read_timeout >= 120s` (already configured in `frontend/nginx.conf` and `k8s/ingress.yaml`).
- **Multi-Replica Backend**: If scaling `backend` beyond 1 replica, enable sticky sessions on your load balancer/Ingress or add a Socket.IO Redis adapter.
