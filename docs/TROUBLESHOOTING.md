# Troubleshooting Guide

Common setup, runtime, AI, authentication, and deployment issues and how to resolve them.

---

## 1. Backend Startup & Configuration Errors

### Error: `Production requires an explicit JWT_SECRET of at least 32 characters`
- **Cause**: `NODE_ENV=production` is set, and `JWT_SECRET` is missing, shorter than 32 characters, or still contains `replace_with_a_strong` (`backend/src/config/env.ts`).
- **Solution**: Generate a strong random secret (e.g., `openssl rand -hex 32`) and set it in `.env`, `.env.docker`, or Kubernetes `Secret`.

### Error: `MongooseServerSelectionError` / MongoDB connection refused
- **Cause**: MongoDB is not running on `127.0.0.1:27017` or `MONGODB_URI` points to the wrong host.
- **Diagnose & Fix**:
  - Local: Ensure `mongod` is running, or check `MONGODB_URI` in `backend/.env`.
  - Docker: Verify `docker compose ps` shows `mongodb` as `healthy`.
  - Kubernetes: Check `kubectl get pods -n threeshots` and `kubectl logs deployment/mongodb -n threeshots`.

---

## 2. Authentication & Demo Quick Login

### Error: `Demo account not seeded. Run npm run seed on the backend.` (`404`)
- **Cause**: Quick Login was clicked before seeding `admin@threeshots.demo` and `organizer@threeshots.demo`.
- **Solution**:
  - Local: `cd backend && npm run seed`
  - Docker: `docker compose exec backend node dist/scripts/seed.js`

### Error: `Demo quick login is disabled in this environment` (`403`)
- **Cause**: `ENABLE_DEMO_LOGIN` defaults to `false` when `NODE_ENV=production`.
- **Solution**: Register a normal organizer account via `/register`, or set `ENABLE_DEMO_LOGIN=true` only in non-production/demo environments.

### Error: `401 Session has been revoked` or unexpected sign-out
- **Cause**: JWT expired (`24h`), was revoked via `POST /api/auth/logout`, or the backend restarted in development without a persistent `JWT_SECRET` (causing an ephemeral secret to rotate).
- **Solution**: Set a persistent `JWT_SECRET` in `backend/.env` and sign in again.

---

## 3. API Communication & CORS

### Error: Browser CORS policy blocks `/api/*` or Socket.IO requests
- **Cause**: `FRONTEND_URL` on the backend does not include the exact origin (`protocol://host:port`) the browser is using.
- **Solution**: Add the origin to `FRONTEND_URL` (comma-separated, no trailing slash), e.g. `FRONTEND_URL=http://localhost:5173,http://localhost:8080`.

### Error: `429 Too Many Requests`
- **Cause**: `authLimiter` (60 / 15 min), `apiLimiter` (240 / 1 min), or `orchestrationLimiter` (25 / 5 min) was triggered.
- **Solution**: Wait for the rate-limit window to reset (note: limiters are skipped when `NODE_ENV=test`).

---

## 4. AI Multi-Agent & Groq Errors

### Error: `AI service is not configured: GROQ_API_KEY is missing`
- **Cause**: `GROQ_API_KEY` (and `GROQ_PLANNING_API_KEY` for planning) is empty in `backend/.env`.
- **Solution**: Add a valid Groq API key and restart the backend. Check `GET /api/health` (`aiConfigured: true`).

### Error: `Groq API error (404): model_not_found`
- **Cause**: `GROQ_MODEL` is set to a deprecated or inaccessible model ID.
- **Solution**: Set `GROQ_MODEL=openai/gpt-oss-120b` (or another active model available to your Groq organization).

### Error: `Groq API error (429): Rate limit reached ... TPM`
- **Cause**: Free/on-demand Groq tokens-per-minute quota exhausted during multi-cycle planning.
- **Solution**: `groqClient.ts` retries `429` up to 4 times automatically. For heavier usage, supply a separate key in `GROQ_PLANNING_API_KEY` to isolate multi-agent planning quota from `GROQ_API_KEY`.

### Error: `409 AI planning is already in progress for this event`
- **Cause**: An orchestration run is currently active (`verificationStatus: 'in_progress'`).
- **Solution**: Wait for the active run to finish or time out (`60s` per agent call).

---

## 5. Frontend Build & Weather Issues

### Weather tab shows `Forecast horizon unavailable`
- **Cause**: Open-Meteo only provides daily forecasts up to **16 days** ahead, or could not geocode the location string.
- **Solution**: Use a standard city name in `location` (e.g., `Pune`, `Bengaluru`) or test with a date within 16 days.

### TypeScript / Vite build fails after editing dependencies
- **Diagnose**:
  ```bash
  cd frontend && npm run typecheck && npm run build
  cd backend && npm run typecheck && npm run build
  ```
