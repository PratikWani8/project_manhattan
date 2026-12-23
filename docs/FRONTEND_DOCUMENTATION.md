# Frontend Documentation

The ThreeShots frontend is a **React 18 + TypeScript + Vite** single-page application located in `frontend/`.

---

## 1. Folder Structure

```text
frontend/src/
├── App.tsx                  # Lazy routes, QueryClient, AuthProvider, ThemeProvider, MotionConfig
├── main.tsx                 # ReactDOM root mount
├── index.css                # Tailwind directives + Light/Dark CSS custom properties
├── components/
│   ├── DitherVeil.tsx       # ogl WebGL2 dither reveal visual (transparent mode, #c2abd8 paper) on desktop landing page
│   ├── GhostFibers.tsx      # WebGL2 animated ribbon-fiber background scoped exclusively to LandingPage
│   ├── InteractiveRobot.tsx # Rigged 3D GLB humanoid robot with Head-bone cursor tracking
│   ├── ProtectedRoute.tsx   # Auth + optional role ('admin') route guard
│   └── ui/                  # Reusable BrandLogo, EmptyState, MetricCard, Modal, StatusBadge, ThemeToggle
├── features/workspace/      # 11 Event Workspace tab modules + digitalTwinUtils.ts
├── hooks/
│   ├── useAuth.tsx          # AuthContext (login, quickLogin, register, logout, refreshUser)
│   ├── useDebounce.ts       # Debounced search/filter hook
│   └── useTheme.tsx         # Light/Dark theme context with localStorage persistence
├── layouts/
│   └── AppLayout.tsx        # Collapsible sidebar, mobile drawer, top breadcrumb bar
├── pages/                   # Route-level pages (Landing, Login, Register, ForgotPassword, Dashboard, CreateEvent, EventWorkspace, AdminDashboard)
├── services/
│   ├── api.ts               # Fetch wrapper with JWT header injection and 401 token clearing
│   └── socket.ts            # Authenticated Socket.IO client singleton
├── test/                    # Vitest + React Testing Library + axe-core test suites
├── types/index.ts           # Shared TypeScript interfaces matching backend DTOs
└── utils/format.ts          # Currency, date, and duration formatting helpers
```

---

## 2. Routing Configuration (`frontend/src/App.tsx`)

All pages use `React.lazy` with a `<Suspense fallback={<PageLoader />}>` boundary:

| Route | Component | Access |
|---|---|---|
| `/` | `LandingPage` | Public |
| `/login` | `LoginPage` | Public (includes Demo Admin & Demo Organizer Quick Login) |
| `/register` | `RegisterPage` | Public |
| `/forgot-password` | `ForgotPasswordPage` | Public (UI-only request notice) |
| `/dashboard` | `DashboardPage` | Authenticated (`ProtectedRoute`) |
| `/events/new` | `CreateEventPage` | Authenticated (`ProtectedRoute`) |
| `/events/:id` | `EventWorkspacePage` | Authenticated (`ProtectedRoute`) |
| `/admin` | `AdminDashboardPage` | Authenticated + `requireRole="admin"` |
| `*` | Redirect to `/` | Fallback |

---

## 3. State Management & Data Fetching

- **Server State (`@tanstack/react-query`)**: Configured with `retry: 1`, `refetchOnWindowFocus: false`, and `staleTime: 15000`. Mutations invalidate relevant query keys (e.g., `['event', id]`, `['budget', id]`, `['schedule', id]`).
- **Real-Time Synchronization**: `EventWorkspacePage.tsx` connects via `getSocket()`, emits `join:event` for the active `eventId`, and invalidates React Query caches upon receiving `agent:started`, `agent:thinking`, `agent:review`, `plan:updated`, `budget:updated`, or `task:updated`.
- **Auth State (`useAuth.tsx`)**: Stores the JWT in `localStorage` (`threeshots_token`) when "Remember session" is enabled or `sessionStorage` when unchecked, and hydrates `user` via `GET /api/auth/me`.

---

## 4. Key Workspace Modules (`frontend/src/features/workspace/`)

- **`OverviewTab.tsx`**: Event summary, verification status, quick trigger to AI Planning, and Post-Event Analytics submission form.
- **`AgentControlCenterTab.tsx`**: React Flow (`@xyflow/react`) draggable 3-agent DAG with left-side zoom/lock controls, live cycle/timing cards, expandable execution logs, **Run Multi-Agent Planning**, and **Accept Manual Review** buttons.
- **`ScheduleTab.tsx`**: FullCalendar (`dayGrid`, `timeGrid`, `list`) + inline activity editor and deterministic conflict banner.
- **`BudgetTab.tsx`**: 11-category allocation editor, Recharts visualization, expense logger, and human-approved **Budget Optimizer** modal.
- **`TasksTab.tsx`**: Mastermind dependency-linked tasks + Workhorse execution checklist toggles.
- **`GuestsTab.tsx`**: Guest table, QR code modal (`qrcode.react`), and duplicate-blocked QR check-in scanner/input.
- **`VendorsTab.tsx`**: 7-category vendor quote tracker.
- **`RiskAnalysisTab.tsx`**: Filterable risk matrix + live Open-Meteo weather forecast card for outdoor events.
- **`DigitalTwinTab.tsx` & `digitalTwinUtils.ts`**: Interactive 2D drag-and-drop venue planner, crowd density & overlap alerts, Three.js 3D preview, and **Optimize with AI** button.
- **`SimulationTab.tsx`**: What-if constraint editor, side-by-side comparison metrics (with defensive `Array.isArray(sim.comparison.warnings)` guard), and **Approve & Apply** workflow.
- **`ReportsTab.tsx`**: `jsPDF` + `jspdf-autotable` multi-section PDF export and formula-injection-sanitized CSV export.

---

## 5. Styling System & Accessibility

- **Theme Tokens**: Semantic RGB CSS variables (`--ts-canvas`, `--ts-sidebar`, `--ts-card`, `--ts-accent`, `--ts-success`, `--ts-warning`, `--ts-danger`) defined in `frontend/src/index.css` and mapped in `frontend/tailwind.config.js`. App/dashboard pages default to Light Mode with a `<ThemeToggle />` persisting `.dark` on `<html>`. The **Landing Page (`LandingPage.tsx`) only** is locked to dark mode via a `.dark` class on its root container (without altering `localStorage` or the dashboard theme) and omits `<ThemeToggle />`.
- **Landing Page Visuals**: `<GhostFibers />` renders strictly on `LandingPage.tsx` (`lightMode={false}`) as a fixed pointer-events-none background. `<DitherVeil />` renders on the right side of the `#event-types` section on desktop (`hidden lg:col-span-5 lg:block`) with `transparent` premultiplied alpha and `paperColor="#c2abd8"`. Both components safely guard WebGL2, `ResizeObserver`, and `IntersectionObserver` for `jsdom` test compatibility.
- **Reduced Motion**: Wrapped in `<MotionConfig reducedMotion="user">`; `InteractiveRobot.tsx` also respects `prefers-reduced-motion`.
- **Accessibility**: `eslint-plugin-jsx-a11y` in lint rules and automated `axe-core` WCAG assertions across pages and tabs in `frontend/src/test/`.
