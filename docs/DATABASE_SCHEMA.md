# Database Schema

ThreeShots uses **MongoDB** as its single database, accessed exclusively by the **Go backend** via the official MongoDB Go Driver (`backend-go/internal/database/mongo.go` & `internal/models/models.go`). All **12 collections**, BSON field names, ObjectId relationships, unique indexes, compound indexes, and the `revokedtokens` TTL index are preserved verbatim from the legacy Mongoose schemas (`backend/src/models/`) with zero resets or drops.

---

## 1. Entity-Relationship Diagram

```mermaid
erDiagram
    User ||--o{ Event : "owns (ownerId)"
    User ||--o{ ActivityLog : "triggers (userId)"
    Event ||--o{ Task : "has (eventId)"
    Event ||--|| Budget : "has (eventId, unique)"
    Event ||--|| Schedule : "has (eventId, unique)"
    Event ||--o{ Risk : "has (eventId)"
    Event ||--o{ Vendor : "has (eventId)"
    Event ||--o{ Guest : "has (eventId)"
    Event ||--o{ Simulation : "has (eventId)"
    Event ||--o{ AgentExecution : "records (eventId)"
    Event ||--o{ ActivityLog : "logs (eventId)"
    AgentExecution ||--o{ AgentExecution : "chains (parentExecutionId)"
```

---

## 2. Collections & Schemas

### 2.1 `User` (`backend/src/models/User.ts`)

| Field | Type | Required | Default | Constraints / Indexes |
|---|---|---|---|---|
| `name` | `String` | Yes | — | `trim`, `maxlength: 120` |
| `email` | `String` | Yes | — | `unique`, `lowercase`, `trim`, `index` |
| `password` | `String` | Yes | — | `select: false` (bcrypt hash) |
| `role` | `String` | No | `'organizer'` | `enum: ['admin', 'organizer']`, `index` |
| `isDemo` | `Boolean` | No | `false` | Marks seeded demo accounts |
| `profileImage` | `String` | No | — | Optional avatar URL |
| `createdAt`, `updatedAt` | `Date` | Auto | — | Mongoose `timestamps: true` |

---

### 2.2 `RevokedToken` (`backend/src/models/RevokedToken.ts`)

| Field | Type | Required | Constraints / Indexes |
|---|---|---|---|
| `jti` | `String` | Yes | `unique`, `index` |
| `expiresAt` | `Date` | Yes | TTL index: `expireAfterSeconds: 0` (auto-purged on JWT expiry) |

---

### 2.3 `Event` (`backend/src/models/Event.ts`)

| Field | Type | Required | Default | Constraints / Indexes |
|---|---|---|---|---|
| `ownerId` | `ObjectId` (`User`) | Yes | — | `index`; compound `{ ownerId: 1, date: 1 }`, `{ ownerId: 1, status: 1 }` |
| `name` | `String` | Yes | — | `trim`, `maxlength: 180` |
| `category` | `String` | Yes | — | `enum`: `College festival`, `Workshop`, `Conference`, `Birthday`, `Wedding`, `Corporate event`, `Concert`, `Community event`, `Custom event` |
| `description` | `String` | Yes | — | `maxlength: 4000` |
| `date` | `Date` | Yes | — | `index` |
| `durationHours` | `Number` | Yes | `6` | `min: 0.5`, `max: 168` |
| `startTime` | `String` | Yes | `'09:00'` | `HH:mm` |
| `endTime` | `String` | Yes | `'18:00'` | `HH:mm` |
| `location` | `String` | Yes | — | `trim`, `maxlength: 300` |
| `isOutdoor` | `Boolean` | No | `false` | Triggers weather checks |
| `guestCount` | `Number` | Yes | — | `min: 1`, `max: 1000000` |
| `budget` | `Number` | Yes | — | `min: 0` |
| `currency` | `String` | Yes | `'INR'` | `uppercase`, `maxlength: 6` |
| `style` | `String` | No | — | `trim`, `maxlength: 120` |
| `requirements` | `Object` | No | `{}` | `activities[]`, `catering`, `venue`, `equipment[]`, `special`, `budgetPriorities[]`, `emergencyReservePercent` (`0–50`, default `10`) |
| `status` | `String` | No | `'draft'` | `enum: ['draft', 'planning', 'planned', 'active', 'completed']`, `index` |
| `verificationStatus` | `String` | No | `'unverified'` | `enum: ['unverified', 'in_progress', 'verified', 'requires_manual_review']`, `index` |
| `verificationSummary` | `String` | No | — | Audit / review outcome |
| `lastOrchestrationAt` | `Date` | No | — | Last AI planning timestamp |
| `venueLayout` | `Object` | No | 6 default elements | `widthMeters` (`5–300`, default `30`), `depthMeters` (`5–300`, default `20`), `elements[]` (`id`, `type`, `label`, `x`, `y`, `width >= 1`, `depth >= 1`, `capacity >= 0`) |
| `postEventReport` | `Object` | No | — | `actualAttendance`, `actualExpenses`, `completedTasksCount`, `delaysNotes`, `vendorPerformanceNotes`, `guestFeedbackSummary`, `incidentsNotes`, `overallRating` (`1–5`), `recommendations[]`, `submittedAt` |

---

### 2.4 `Budget` (`backend/src/models/Budget.ts`)

One-to-one with `Event` (`eventId` has `unique: true`).

| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
| `eventId` | `ObjectId` (`Event`) | Yes | — | `unique`, `index` |
| `currency` | `String` | No | `'INR'` | — |
| `totalBudget` | `Number` | Yes | — | `min: 0` |
| `allocatedBudget` | `Number` | No | `0` | `min: 0` |
| `estimatedExpenses` | `Number` | No | `0` | `min: 0` |
| `actualExpenses` | `Number` | No | `0` | `min: 0` |
| `emergencyReserve` | `Number` | No | `0` | `min: 0` |
| `categories` | `[CategoryItem]` | No | `[]` | 11 fixed categories (`Venue`, `Catering`, `Decoration`, `Sound and lighting`, `Photography`, `Marketing`, `Transportation`, `Staff`, `Equipment`, `Miscellaneous`, `Emergency reserve`) with `allocated`, `estimated`, `actual`, `priceSource`, `flexible`, `notes` |
| `expenses` | `[ExpenseItem]` | No | `[]` | `id`, `category`, `title`, `amount >= 0`, `priceSource`, `date`, `notes` |
| `costOptimizations` | `[String]` | No | `[]` | Workhorse optimization notes |
| `pendingOptimization` | `Mixed` | No | `null` | Proposed allocation reductions awaiting user approval |

---

### 2.5 `Schedule` (`backend/src/models/Schedule.ts`)

One-to-one with `Event` (`eventId` has `unique: true`).

| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
| `eventId` | `ObjectId` (`Event`) | Yes | — | `unique`, `index` |
| `activities` | `[Activity]` | No | `[]` | `id`, `title`, `description`, `date`, `startTime`, `endTime`, `durationMinutes >= 1`, `assignedRole`, `priority`, `dependencies[]`, `exclusiveResources[]`, `isPreparation` |
| `conflicts` | `[Conflict]` | No | `[]` | `activityAId`, `activityBId`, `activityATitle`, `activityBTitle`, `resource`, `reason`, `severity` (`high` / `critical`) |
| `executionChecklist` | `[ChecklistItem]` | No | `[]` | `stepId`, `taskRef`, `action`, `ownerRole`, `completed` |
| `isValid` | `Boolean` | No | `true` | `conflicts.length === 0` |
| `lastValidatedAt` | `Date` | No | `Date.now` | Updated on orchestration and `/schedule/validate` |

---

### 2.6 `Task` (`backend/src/models/Task.ts`)

| Field | Type | Required | Default | Constraints / Indexes |
|---|---|---|---|---|
| `eventId` | `ObjectId` (`Event`) | Yes | — | `index`; `{ eventId: 1, externalId: 1 }`, `{ eventId: 1, status: 1, deadline: 1 }` |
| `externalId` | `String` | Yes | — | e.g., `T1` (AI) or `M-XXXXXX` (manual) |
| `title` | `String` | Yes | — | `trim`, `maxlength: 200` |
| `description` | `String` | No | `''` | — |
| `priority` | `String` | No | `'medium'` | `enum: ['critical', 'high', 'medium', 'low']`, `index` |
| `assignedRole` | `String` | No | `'Event Coordinator'` | — |
| `status` | `String` | No | `'pending'` | `enum: ['pending', 'in_progress', 'completed', 'blocked']`, `index` |
| `estimatedDurationMinutes` | `Number` | No | `60` | `min: 5` |
| `deadline` | `Mixed` | No | — | `Date` or ISO string |
| `dependencies` | `[String]` | No | `[]` | References `externalId`s |
| `resources` | `[String]` | No | `[]` | Required resources |
| `completionCriteria` | `String` | No | `''` | — |
| `source` | `String` | No | `'ai'` | `enum: ['ai', 'manual']` |

---

### 2.7 `Guest` (`backend/src/models/Guest.ts`)

| Field | Type | Required | Default | Constraints / Indexes |
|---|---|---|---|---|
| `eventId` | `ObjectId` (`Event`) | Yes | — | `index`; compound unique `{ eventId: 1, email: 1 }` |
| `name` | `String` | Yes | — | `trim`, `maxlength: 140` |
| `email` | `String` | Yes | — | `trim`, `lowercase` |
| `group` | `String` | No | `'General'` | `trim` |
| `rsvpStatus` | `String` | No | `'invited'` | `enum: ['invited', 'confirmed', 'declined', 'pending']` |
| `dietaryRequirements` | `String` | No | `''` | — |
| `accessibilityRequirements` | `String` | No | `''` | — |
| `invitationId` | `String` | Yes | — | `unique`, `index`; format `TS-<EVENT5>-<HEX8>` |
| `checkInStatus` | `String` | No | `'not_checked_in'` | `enum: ['not_checked_in', 'checked_in']` |
| `checkedInAt` | `Date` | No | — | Set on check-in |

---

### 2.8 `Vendor` (`backend/src/models/Vendor.ts`)

| Field | Type | Required | Default | Constraints / Indexes |
|---|---|---|---|---|
| `eventId` | `ObjectId` (`Event`) | Yes | — | `index`; `{ eventId: 1, category: 1 }` |
| `name` | `String` | Yes | — | `trim`, `maxlength: 160` |
| `category` | `String` | Yes | — | `enum`: `Venues`, `Catering`, `Decorators`, `Photographers`, `Sound and lighting`, `Transportation`, `Equipment rentals` |
| `contact` | `Object` | No | `{}` | `phone`, `email`, `person` |
| `quotedPrice` | `Number` | Yes | — | `min: 0` |
| `currency` | `String` | No | `'INR'` | — |
| `availability` | `String` | No | `'unverified'` | `enum: ['available', 'tentative', 'unavailable', 'unverified']` |
| `selected` | `Boolean` | No | `false` | — |
| `notes` | `String` | No | `''` | — |
| `priceSource` | `String` | No | `'user_provided'` | `enum: ['user_provided', 'verified_external']` |

---

### 2.9 `Risk` (`backend/src/models/Risk.ts`)

| Field | Type | Required | Default | Constraints / Indexes |
|---|---|---|---|---|
| `eventId` | `ObjectId` (`Event`) | Yes | — | `index`; `{ eventId: 1, severity: 1, status: 1 }` |
| `title` | `String` | Yes | — | `trim`, `maxlength: 200` |
| `category` | `String` | Yes | — | `Financial`, `Scheduling`, `Vendor`, `Weather`, `Guest experience`, `Logistics`, `Safety`, `Resource availability` |
| `description` | `String` | Yes | — | — |
| `probability` | `Number` | Yes | `3` | `1–5` |
| `impact` | `Number` | Yes | `3` | `1–5` |
| `severity` | `String` | No | `'medium'` | `enum: ['low', 'medium', 'high', 'critical']`, `index` |
| `affectedTasks` | `[String]` | No | `[]` | — |
| `mitigation` | `String` | No | `''` | — |
| `contingencyAction` | `String` | No | `''` | — |
| `source` | `String` | No | `'devils_advocate'` | `enum: ['devils_advocate', 'weather', 'deterministic', 'manual']` |
| `isAssumption` | `Boolean` | No | `true` | — |
| `status` | `String` | No | `'open'` | `enum: ['open', 'mitigated', 'accepted', 'resolved']`, `index` |

---

### 2.10 `Simulation`, `AgentExecution`, `ActivityLog`

- **`Simulation`** (`backend/src/models/Simulation.ts`, index `{ eventId: 1, createdAt: -1 }`): Stores `name`, `originalConstraints`, `modifiedConstraints`, `generatedPlan`, `comparison`, `status` (`running` | `completed` | `approved` | `rejected` | `failed`), `errorMessage`.
- **`AgentExecution`** (`backend/src/models/AgentExecution.ts`, indexes `{ eventId: 1, createdAt: -1 }`, `{ eventId: 1, agentType: 1, createdAt: -1 }`): Stores `runId`, `agentType` (`mastermind` | `workhorse` | `devils_advocate`), `input`, `output`, `status` (`idle` | `thinking` | `executing` | `reviewing` | `waiting` | `completed` | `failed`), `durationMs`, `validationFindings`, `retryCount`, `cycleNumber`, `parentExecutionId`, `errorMessage`.
- **`ActivityLog`** (`backend/src/models/ActivityLog.ts`, index `{ userId: 1, timestamp: -1 }`): Stores `eventId` (nullable), `userId`, `actor`, `action`, `details`, `timestamp`.

---

## 3. Important Database Operations

- **Event Creation**: Creates `Event`, initializes `Budget` (11 categories + reserve) and empty `Schedule`, and writes an `ActivityLog` entry.
- **Cascading Event Deletion**: `DELETE /api/events/:id` executes `Promise.all` `deleteMany` across `Task`, `Schedule`, `Budget`, `Risk`, `Vendor`, `Guest`, `Simulation`, `AgentExecution`, `ActivityLog`, and deletes the `Event`.
- **Atomic Orchestration Lock**: `Event.findOneAndUpdate({ _id, verificationStatus: { $ne: 'in_progress' } }, ...)` prevents concurrent duplicate AI runs.
