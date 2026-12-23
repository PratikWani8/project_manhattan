# Authentication & Authorization

ThreeShots implements stateless **JWT (`HS256`) authentication** paired with server-side **token revocation (`RevokedToken`)**, **bcrypt password hashing**, and **strict resource ownership enforcement**.

---

## 1. User Registration & Login Flows

```mermaid
sequenceDiagram
    participant U as Browser (React)
    participant A as Auth API (/api/auth)
    participant S as authService.ts
    participant DB as MongoDB (User / RevokedToken)

    Note over U,DB: Registration
    U->>A: POST /api/auth/register { name, email, password }
    A->>S: registerSchema.parse(req.body)
    S->>DB: User.findOne({ email })
    S->>S: bcrypt.hash(password, 12)
    S->>DB: User.create({ role: 'organizer', isDemo: false })
    S->>S: jwt.sign({ userId, role, email, jti }, HS256, 24h)
    A-->>U: 201 Created { token, user }

    Note over U,DB: Login & Logout
    U->>A: POST /api/auth/login { email, password }
    A->>S: authenticateWithCredentials()
    S->>DB: User.findOne({ email }).select('+password')
    S->>S: bcrypt.compare(password, user.password)
    A-->>U: 200 OK { token, user }
    U->>A: POST /api/auth/logout (Authorization: Bearer token)
    A->>S: revokeToken(jti, exp)
    S->>DB: RevokedToken.create({ jti, expiresAt })
    A-->>U: 200 OK { message: "Logged out successfully" }
```

---

## 2. Password Hashing & Verification

- **Hashing**: `bcrypt.hash(password, 12)` (`12` salt rounds) in `authService.ts` and `seed.ts`.
- **Storage**: `User.password` is marked `select: false` in `User.ts` so queries never return password hashes by default.
- **Verification**: `bcrypt.compare(candidate, user.password)` during `POST /api/auth/login` and `POST /api/auth/demo-login`.

---

## 3. JWT Lifecycle & Revocation

- **Signing (`signAuthToken`)**:
  - Claims: `{ userId, role, email, jti: crypto.randomUUID() }`
  - Algorithm: `HS256`
  - Expiration: `24h`
- **Verification (`authenticate` middleware & `socketServer.ts`)**:
  1. Extracts `Bearer <token>` from `Authorization` header (or `socket.handshake.auth.token`).
  2. Verifies signature and expiry using `jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] })`.
  3. Checks `RevokedToken.exists({ jti: decoded.jti })`. If revoked, rejects with `401 Unauthorized`.
  4. Loads the current `User` from MongoDB so deleted accounts lose access immediately.
- **Logout Behavior**:
  - Frontend calls `POST /api/auth/logout`, clears `localStorage` / `sessionStorage` (`threeshots_token`), and disconnects Socket.IO.
  - Backend stores `{ jti, expiresAt }` in `RevokedToken` with a MongoDB TTL index (`expireAfterSeconds: 0`) so revoked tokens are rejected across both REST and Socket.IO until they naturally expire.

---

## 4. Demo Quick Login

- **Endpoints**: `POST /api/auth/demo-login` (`{ role: 'admin' | 'organizer' }`) or normal `/api/auth/login` if `VITE_DEMO_*_PASSWORD` is configured.
- **Guard**: Controlled by `ENABLE_DEMO_LOGIN` (defaults to `true` outside `production`, `false` in `production` unless explicitly enabled). When disabled, `/api/auth/demo-login` returns `403 Forbidden`.
- **Isolation**: Demo accounts authenticate through real bcrypt + JWT verification and are subject to the exact same `verifyEventOwnership` checks as regular users.

---

## 5. Roles, Permissions & Protected Routes

| Role | Capabilities |
|---|---|
| `organizer` | Create/manage own events, run AI orchestration, manage workspace tabs, accept manual reviews, run simulations, export reports. |
| `admin` | Everything `organizer` can do for their own events **plus** access `/admin` (`GET /api/admin/overview`, `PATCH /api/admin/users/:userId/role`). |

- **Frontend Guards**: `ProtectedRoute` (`frontend/src/components/ProtectedRoute.tsx`) redirects unauthenticated users to `/login` and non-admins from `/admin` to `/dashboard`.
- **Backend Guards**: `authenticate` + `requireRole('admin')` on `/api/admin/*`; `authenticate` + `verifyEventOwnership` on `/api/events/:id/*` (including `admin` users—admins cannot mutate another user's private event).

---

## 6. Password Reset Status

`/forgot-password` (`ForgotPasswordPage.tsx`) is **UI-only** in the current release: submitting the form displays a local confirmation message and directs self-hosted users without SMTP to contact their administrator. No backend password-reset endpoint or token-email flow exists yet.
