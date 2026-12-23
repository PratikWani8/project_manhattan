export type UserRole = 'admin' | 'organizer';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isDemo: boolean;
}

export type EventStatus = 'draft' | 'planning' | 'planned' | 'active' | 'completed';
export type VerificationStatus =
  'unverified' | 'in_progress' | 'verified' | 'requires_manual_review';

export interface VenueLayoutElement {
  id: string;
  type: 'stage' | 'seating' | 'entrance' | 'exit' | 'emergency_exit' | 'food_counter' | 'equipment';
  label: string;
  x: number;
  y: number;
  width: number;
  depth: number;
  capacity?: number;
}

export interface EventItem {
  _id: string;
  ownerId: string;
  name: string;
  category: string;
  description: string;
  date: string;
  durationHours: number;
  startTime: string;
  endTime: string;
  location: string;
  isOutdoor: boolean;
  guestCount: number;
  budget: number;
  currency: string;
  style?: string;
  requirements: {
    activities: string[];
    catering: string;
    venue: string;
    equipment: string[];
    special: string;
    budgetPriorities: string[];
    emergencyReservePercent: number;
  };
  status: EventStatus;
  verificationStatus: VerificationStatus;
  verificationSummary?: string;
  lastOrchestrationAt?: string;
  venueLayout: {
    widthMeters: number;
    depthMeters: number;
    elements: VenueLayoutElement[];
  };
  postEventReport?: {
    actualAttendance: number;
    actualExpenses: number;
    completedTasksCount: number;
    delaysNotes: string;
    vendorPerformanceNotes: string;
    guestFeedbackSummary: string;
    incidentsNotes: string;
    overallRating: number;
    recommendations: string[];
    submittedAt: string;
  };
  createdAt: string;
  updatedAt: string;
}

export type AgentType = 'mastermind' | 'workhorse' | 'devils_advocate';
export type AgentStatus =
  'idle' | 'thinking' | 'executing' | 'reviewing' | 'waiting' | 'completed' | 'failed';

export interface AgentExecutionItem {
  _id: string;
  eventId: string;
  runId: string;
  agentType: AgentType;
  input: unknown;
  output?: unknown;
  status: AgentStatus;
  durationMs: number;
  validationFindings?: unknown;
  retryCount: number;
  cycleNumber: number;
  parentExecutionId?: string | null;
  errorMessage?: string;
  createdAt: string;
}

export interface TaskItem {
  _id: string;
  eventId: string;
  externalId: string;
  title: string;
  description: string;
  priority: 'critical' | 'high' | 'medium' | 'low';
  assignedRole: string;
  status: 'pending' | 'in_progress' | 'completed' | 'blocked';
  estimatedDurationMinutes: number;
  deadline?: string;
  dependencies: string[];
  resources: string[];
  completionCriteria: string;
  source: 'ai' | 'manual';
}

export interface ScheduleActivity {
  id: string;
  title: string;
  description: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  assignedRole: string;
  priority: 'critical' | 'high' | 'medium' | 'low';
  dependencies: string[];
  exclusiveResources: string[];
  isPreparation: boolean;
}

export interface ScheduleConflict {
  activityAId: string;
  activityBId?: string;
  activityATitle: string;
  activityBTitle?: string;
  resource?: string;
  reason: string;
  severity: 'high' | 'critical';
}

export interface ChecklistItem {
  stepId: string;
  taskRef: string;
  action: string;
  ownerRole: string;
  completed: boolean;
}

export interface ScheduleDoc {
  _id: string;
  eventId: string;
  activities: ScheduleActivity[];
  conflicts: ScheduleConflict[];
  executionChecklist?: ChecklistItem[];
  isValid: boolean;
  lastValidatedAt: string;
}

export interface BudgetCategoryItem {
  category: string;
  allocated: number;
  estimated: number;
  actual: number;
  priceSource: 'user_provided' | 'verified_external' | 'ai_estimate';
  flexible: boolean;
  notes?: string;
}

export interface BudgetDoc {
  _id: string;
  eventId: string;
  currency: string;
  totalBudget: number;
  allocatedBudget: number;
  estimatedExpenses: number;
  actualExpenses: number;
  emergencyReserve: number;
  categories: BudgetCategoryItem[];
  expenses: Array<{
    id: string;
    category: string;
    title: string;
    amount: number;
    priceSource: string;
    date: string;
    notes?: string;
  }>;
  costOptimizations: string[];
  pendingOptimization?: {
    overspendingCategories: string[];
    overspendAmount: number;
    proposedAllocations: Array<{
      category: string;
      currentAllocated: number;
      proposedAllocated: number;
      rationale: string;
    }>;
    summary: string;
  } | null;
}

export interface RiskItem {
  _id: string;
  eventId: string;
  title: string;
  category: string;
  description: string;
  probability: number;
  impact: number;
  severity: 'low' | 'medium' | 'high' | 'critical';
  affectedTasks: string[];
  mitigation: string;
  contingencyAction: string;
  source: string;
  isAssumption: boolean;
  status: 'open' | 'mitigated' | 'accepted' | 'resolved';
}

export interface VendorItem {
  _id: string;
  eventId: string;
  name: string;
  category: string;
  contact: {
    phone?: string;
    email?: string;
    person?: string;
  };
  quotedPrice: number;
  currency: string;
  availability: 'available' | 'tentative' | 'unavailable' | 'unverified';
  selected: boolean;
  notes: string;
  priceSource: string;
}

export interface GuestItem {
  _id: string;
  eventId: string;
  name: string;
  email: string;
  group: string;
  rsvpStatus: 'invited' | 'confirmed' | 'declined' | 'pending';
  dietaryRequirements: string;
  accessibilityRequirements: string;
  invitationId: string;
  checkInStatus: 'not_checked_in' | 'checked_in';
  checkedInAt?: string;
}

export interface SimulationItem {
  _id: string;
  eventId: string;
  name: string;
  originalConstraints: {
    guestCount: number;
    budget: number;
    date: string;
    durationHours: number;
    location: string;
    isOutdoor: boolean;
    cateringNotes: string;
    resourceNotes: string;
  };
  modifiedConstraints: {
    guestCount: number;
    budget: number;
    date: string;
    durationHours: number;
    location: string;
    isOutdoor: boolean;
    cateringNotes: string;
    resourceNotes: string;
  };
  generatedPlan: {
    tasks: unknown[];
    schedule: ScheduleActivity[];
    budgetCategories: Array<{ category: string; allocated: number; estimated: number }>;
    risks: unknown[];
    verificationStatus: string;
    auditSummary: string;
  } | null;
  comparison: {
    budgetDelta: number;
    guestDelta: number;
    perGuestBudgetOriginal: number;
    perGuestBudgetSimulated: number;
    feasible: boolean;
    warnings: string[];
    summary: string;
  } | null;
  status: 'running' | 'completed' | 'approved' | 'rejected' | 'failed';
  errorMessage?: string;
  createdAt: string;
}

export interface ActivityLogItem {
  _id: string;
  eventId?: string | null;
  actor: string;
  action: string;
  details: string;
  timestamp: string;
}
