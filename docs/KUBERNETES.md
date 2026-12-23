# ThreeShots Kubernetes Deployment Guide

This guide documents how to containerize, deploy, scale, debug, and manage **ThreeShots** on Kubernetes using the manifests in `k8s/`.

---

## 1. Kubernetes Architecture of ThreeShots

ThreeShots consists of four runtime components inside the `threeshots` namespace:
- **`frontend` (`k8s/frontend/`)**: React + Vite SPA served by Nginx on port `80` (proxies `/api/` and `/socket.io/` to `backend:5000`).
- **`backend` (`k8s/backend/`)**: Go backend (Gin + MongoDB Driver + Socket.IO v4 gateway + gRPC client) running as non-root `UID 1000` on port `5000`.
- **`agent-runtime` (`k8s/agent-runtime/`)**: Internal-only Rust multi-agent orchestration runtime (Tokio + Tonic gRPC) on `ClusterIP :50051`, never exposed via Ingress, holding `GROQ_API_KEY` and `GROQ_PLANNING_API_KEY`.
- **`mongodb` (`k8s/database/`)**: Single-replica `mongo:7` database backed by a `5Gi` PVC on `ClusterIP :27017`.

Build all three application images before applying Kustomize:
```bash
docker build -t threeshots-agent-runtime:latest ./agent-runtime-rust
docker build -t threeshots-backend:latest ./backend-go
docker build --build-arg VITE_API_URL="" -t threeshots-frontend:latest ./frontend
```

```text
Internet / Local Client
        │
        ▼
┌───────────────────────────────────────┐
│  Ingress (threeshots-ingress, nginx)  │
│  host: threeshots.local               │
│   ├─ /api/*        ──► backend:5000   │
│   ├─ /socket.io/*  ──► backend:5000   │
│   └─ /*            ──► frontend:80    │
└───────────────────────────────────────┘
        │                        │
        ▼                        ▼
┌───────────────┐      ┌─────────────────┐
│   frontend    │      │     backend     │
│ (nginx:80)    │─────►│  (node:5000)    │
│ ClusterIP :80 │/api/ │ ClusterIP :5000 │
│ HPA 2..6 pods │/sock │ HPA 2..5 pods   │
└───────────────┘      └────────┬────────┘
                                │
             ┌──────────────────┴──────────────────┐
             ▼                                     ▼
   ┌───────────────────┐                ┌──────────────────────┐
   │     mongodb       │                │  External Groq API   │
   │  (mongo:7:27017)  │                │  (api.groq.com)      │
   │  ClusterIP :27017 │                └──────────────────────┘
   │  1 replica + PVC  │
   └───────────────────┘
```

- **`frontend` (`k8s/frontend/`)**: Serves the built React + Vite SPA, static assets, and 3D `.glb` robot via `nginx:1.27-alpine` on port `80`. `frontend/nginx.conf` also proxies `/api/` and `/socket.io/` to `http://backend:5000`, which resolves via Kubernetes internal DNS (`backend.threeshots.svc.cluster.local:5000`) when accessed directly via `port-forward`.
- **`backend` (`k8s/backend/`)**: Go backend (Gin + MongoDB Driver + Socket.IO v4 gateway + gRPC client) running as non-root `UID 1000` on port `5000` with `/api/health` readiness, liveness, and startup probes.
- **`mongodb` (`k8s/database/`)**: Single-replica `mongo:7` database backed by a `5Gi` `PersistentVolumeClaim` (`mongodb-data-pvc`) and exposed internally only via `ClusterIP` on port `27017`.

---

## 2. Prerequisites and Installation

Install the following tools locally:

- **Docker**: Docker Desktop or Docker Engine (`docker --version`)
- **kubectl**: Kubernetes CLI (`kubectl version --client`) with built-in Kustomize (`kubectl kustomize`)
- **Local Kubernetes Cluster** (choose one):
  - **Docker Desktop Kubernetes**: Enable Kubernetes in Docker Desktop Settings
  - **Minikube**: `minikube start`
  - **Kind**: `kind create cluster --name threeshots`
- **NGINX Ingress Controller** (required only if using `k8s/ingress.yaml` instead of `kubectl port-forward`):
  - Minikube: `minikube addons enable ingress`
  - Kind / Docker Desktop: install `ingress-nginx` per the official Ingress-NGINX docs
- **Metrics Server** (required for `HorizontalPodAutoscaler` in `k8s/hpa.yaml`):
  - Minikube: `minikube addons enable metrics-server`

---

## 3. Docker Image Build Instructions

Build the backend and frontend images from the repository root using the existing Dockerfiles:

```bash
# Build the Rust agent runtime image
docker build -t threeshots-agent-runtime:latest ./agent-runtime-rust

# Build the Go backend image
docker build -t threeshots-backend:latest ./backend-go

# Build the frontend image (empty VITE_API_URL uses relative /api & /socket.io paths)
docker build --build-arg VITE_API_URL="" -t threeshots-frontend:latest ./frontend
```

Verify the built images:

```bash
docker images | grep threeshots
```

---

## 4. Image Tagging and Loading into Local Clusters

Because `k8s/backend/deployment.yaml` and `k8s/frontend/deployment.yaml` set `imagePullPolicy: IfNotPresent`, local clusters can use locally built images without pushing to a remote registry:

### Docker Desktop Kubernetes
Images built with `docker build` are immediately visible to Docker Desktop's Kubernetes node.

### Minikube
Load the local images into Minikube:

```bash
minikube image load threeshots-backend:latest
minikube image load threeshots-frontend:latest
```

### Kind
Load the local images into your Kind cluster:

```bash
kind load docker-image threeshots-backend:latest --name threeshots
kind load docker-image threeshots-frontend:latest --name threeshots
```

### Remote Registry (Production / Cloud Clusters)
Tag and push to your container registry (for example GHCR or Docker Hub), then update `image:` in `k8s/backend/deployment.yaml` and `k8s/frontend/deployment.yaml` (or use `kustomize edit set image`):

```bash
docker tag threeshots-backend:latest ghcr.io/<org>/threeshots-backend:1.0.0
docker tag threeshots-frontend:latest ghcr.io/<org>/threeshots-frontend:1.0.0
docker push ghcr.io/<org>/threeshots-backend:1.0.0
docker push ghcr.io/<org>/threeshots-frontend:1.0.0
```

---

## 5. Namespace Setup

All ThreeShots resources live in the `threeshots` namespace (`k8s/namespace.yaml`). Applying Kustomize creates it automatically, or you can create it manually first:

```bash
kubectl apply -f k8s/namespace.yaml
kubectl get namespace threeshots
```

---

## 6. ConfigMap and Secret Configuration

### Non-Sensitive Configuration (`k8s/configmap.yaml`)
`threeshots-config` supplies:
- `NODE_ENV: "production"`
- `PORT: "5000"`
- `GROQ_MODEL: "openai/gpt-oss-120b"`
- `FRONTEND_URL: "http://threeshots.local,http://localhost:8080,http://localhost:3000"`
- `ENABLE_DEMO_LOGIN: "false"`

Update `FRONTEND_URL` in `k8s/configmap.yaml` to match your actual domain(s) before deploying.

### Sensitive Credentials (`k8s/secrets.example.yaml`)
Never commit real secrets to Git. `k8s/secrets.yaml` is gitignored.

Create your real secret locally before deploying:

1. Copy the template:
   ```bash
   cp k8s/secrets.example.yaml k8s/secrets.yaml
   ```
2. Replace every `CHANGE_ME_*` value in `k8s/secrets.yaml`:
   - `MONGODB_URI`: `mongodb://mongodb.threeshots.svc.cluster.local:27017/threeshots` (or your managed MongoDB Atlas connection string)
   - `JWT_SECRET`: strong random secret of at least 32 characters (required in production)
   - `GROQ_API_KEY`: your Groq API key for general AI features
   - `GROQ_PLANNING_API_KEY`: your dedicated Groq API key for multi-agent planning (or the same key if sharing quota)

Or create the secret imperatively from the CLI without writing a file:

```bash
kubectl create secret generic threeshots-secrets \
  --namespace threeshots \
  --from-literal=MONGODB_URI="mongodb://mongodb.threeshots.svc.cluster.local:27017/threeshots" \
  --from-literal=JWT_SECRET="your-strong-32-char-or-longer-jwt-secret" \
  --from-literal=GROQ_API_KEY="gsk_your_groq_api_key" \
  --from-literal=GROQ_PLANNING_API_KEY="gsk_your_groq_planning_api_key"
```

> **Note:** If you create `threeshots-secrets` imperatively or apply `k8s/secrets.yaml` separately, remove `secrets.example.yaml` from `k8s/kustomization.yaml` (or apply `secrets.yaml` after `kubectl apply -k k8s/` so placeholder values do not overwrite your real secret).

---

## 7. Deployment Instructions

Deploy the full stack with Kustomize:

```bash
kubectl apply -k k8s/
```

If you created a local `k8s/secrets.yaml` with real credentials, apply it immediately afterward:

```bash
kubectl apply -f k8s/secrets.yaml
kubectl rollout restart deployment/backend -n threeshots
```

Optional: seed demo accounts after MongoDB and the backend are running (using `go run ./cmd/seed` locally against a port-forwarded MongoDB service, or via your compiled seed binary).

### Accessing the Application Locally via Port-Forwarding

```bash
kubectl port-forward svc/frontend -n threeshots 8080:80
```

Open `http://localhost:8080` in your browser. Nginx inside the `frontend` pod automatically proxies `/api/*` and `/socket.io/*` to `http://backend:5000`.

---

## 8. Service Discovery and Networking

- **`frontend` (`ClusterIP`, port `80`)**: Internal HTTP endpoint for Ingress or `port-forward`.
- **`backend` (`ClusterIP`, port `5000`)**: Reachable internally at `backend` (same namespace) or `backend.threeshots.svc.cluster.local:5000`.
- **`mongodb` (`ClusterIP`, port `27017`)**: Internal database service at `mongodb.threeshots.svc.cluster.local:27017`. Never exposed via `NodePort`, `LoadBalancer`, or `Ingress`.

---

## 9. Ingress Configuration

`k8s/ingress.yaml` configures `nginx` Ingress path-based routing for `host: threeshots.local`:
- `/api` -> `backend:5000`
- `/socket.io` -> `backend:5000` (with WebSocket and `120s` timeout annotations)
- `/` -> `frontend:80`

To test Ingress locally:
1. Ensure an NGINX Ingress Controller is running in your cluster.
2. Map `threeshots.local` to your cluster's Ingress IP in `/etc/hosts` (or `C:\Windows\System32\drivers\etc\hosts`):
   ```text
   127.0.0.1 threeshots.local
   ```
   (For Minikube, use the IP returned by `minikube ip`.)
3. Visit `http://threeshots.local`.

### Optional Production TLS with cert-manager
Uncomment the `cert-manager.io/cluster-issuer`, `ssl-redirect`, and `tls:` blocks in `k8s/ingress.yaml`, replace `threeshots.example.com` with your production domain, and update `FRONTEND_URL` in `k8s/configmap.yaml` to `https://threeshots.example.com`.

---

## 10. Autoscaling Configuration

`k8s/hpa.yaml` configures `HorizontalPodAutoscaler` (`autoscaling/v2`) for stateless services only:
- **`backend-hpa`**: `2` to `5` replicas, scaling at `75%` CPU or `80%` memory utilization.
- **`frontend-hpa`**: `2` to `6` replicas, scaling at `75%` CPU utilization.
- **`mongodb`**: Intentionally excluded from HPA because a single `ReadWriteOnce` PVC deployment cannot scale horizontally as stateless replicas.

Check HPA status:

```bash
kubectl get hpa -n threeshots
```

---

## 11. Monitoring Pod Health

```bash
kubectl get pods -n threeshots
kubectl get services -n threeshots
kubectl get deployments -n threeshots
kubectl get pvc -n threeshots
kubectl describe pods -n threeshots
```

Wait for all deployments to become ready:

```bash
kubectl rollout status deployment/mongodb -n threeshots
kubectl rollout status deployment/backend -n threeshots
kubectl rollout status deployment/frontend -n threeshots
```

---

## 12. Viewing Logs and Debugging

```bash
# Stream backend API and multi-agent logs
kubectl logs -f deployment/backend -n threeshots

# Stream frontend nginx logs
kubectl logs -f deployment/frontend -n threeshots

# Stream MongoDB logs
kubectl logs -f deployment/mongodb -n threeshots

# Inspect cluster events for scheduling, probe, or image pull issues
kubectl get events -n threeshots --sort-by=.lastTimestamp
```

---

## 13. Updating Deployments

After rebuilding an image (`threeshots-backend:latest` or `threeshots-frontend:latest`) and loading it into your cluster:

```bash
kubectl rollout restart deployment/backend -n threeshots
kubectl rollout restart deployment/frontend -n threeshots
```

If you changed `k8s/configmap.yaml` or `k8s/secrets.yaml`, apply the change and restart `backend` so pods pick up updated environment variables:

```bash
kubectl apply -k k8s/
kubectl rollout restart deployment/backend -n threeshots
```

---

## 14. Scaling Deployments

Manual scaling (note: HPA will reconcile `backend` and `frontend` within their configured min/max bounds if active):

```bash
kubectl scale deployment/backend -n threeshots --replicas=3
kubectl scale deployment/frontend -n threeshots --replicas=3
```

---

## 15. Rollback Procedures

Check revision history and roll back to the previous working version:

```bash
kubectl rollout history deployment/backend -n threeshots
kubectl rollout undo deployment/backend -n threeshots

kubectl rollout history deployment/frontend -n threeshots
kubectl rollout undo deployment/frontend -n threeshots
```

---

## 16. Complete Cleanup Instructions

Remove all ThreeShots resources and the `threeshots` namespace (this also deletes `mongodb-data-pvc` and persisted MongoDB data):

```bash
kubectl delete -k k8s/
```

Or delete the entire namespace directly:

```bash
kubectl delete namespace threeshots
```

---

## 17. Production Deployment Recommendations

1. **Use Managed MongoDB**: Replace the in-cluster `mongodb` deployment with MongoDB Atlas (or a replicaset Operator) and set `MONGODB_URI` in `threeshots-secrets`.
2. **Socket.IO Multi-Replica Scaling**: `backend` defaults to `2` replicas (and up to `5` via HPA). In production with multiple `backend` pods, configure sticky sessions on the Ingress (`nginx.ingress.kubernetes.io/affinity: "cookie"`) or add a Socket.IO Redis adapter so WebSocket handshakes and room broadcasts stay consistent across pods.
3. **External Secrets Management**: Use Sealed Secrets, External Secrets Operator, or cloud KMS instead of plain Kubernetes `Secret` manifests.
4. **TLS & Strict CORS**: Enable cert-manager TLS in `k8s/ingress.yaml` and restrict `FRONTEND_URL` in `k8s/configmap.yaml` to your exact HTTPS origin.
5. **Pin Image Tags**: Replace `:latest` tags with immutable version or Git SHA tags in production.
6. **Non-Root Frontend Image**: If cluster PodSecurityPolicies or Pod Security Standards (`restricted`) require non-root containers for every pod, switch the frontend nginx image to an unprivileged nginx variant (listening on port `8080`) and update `targetPort` in `k8s/frontend/service.yaml`.
