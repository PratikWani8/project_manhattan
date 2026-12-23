package models

import (
	"time"

	"go.mongodb.org/mongo-driver/bson/primitive"
)

// Exact 11 budget categories preserved from legacy ThreeShots schema.
var BudgetCategories = []string{
	"Venue",
	"Catering",
	"Decoration",
	"Sound and lighting",
	"Photography",
	"Marketing",
	"Transportation",
	"Staff",
	"Equipment",
	"Miscellaneous",
	"Emergency reserve",
}

var EventCategories = []string{
	"College festival",
	"Workshop",
	"Conference",
	"Birthday",
	"Wedding",
	"Corporate event",
	"Concert",
	"Community event",
	"Custom event",
}

var VendorCategories = []string{
	"Venues",
	"Catering",
	"Decorators",
	"Photographers",
	"Sound and lighting",
	"Transportation",
	"Equipment rentals",
}

var RiskCategories = []string{
	"Financial",
	"Scheduling",
	"Vendor",
	"Weather",
	"Guest experience",
	"Logistics",
	"Safety",
	"Resource availability",
}

var VenueElementTypes = []string{
	"stage",
	"seating",
	"entrance",
	"exit",
	"emergency_exit",
	"food_counter",
	"equipment",
}

var PriceSources = []string{
	"user_provided",
	"verified_external",
	"ai_estimate",
}

type User struct {
	ID           primitive.ObjectID `bson:"_id,omitempty" json:"_id"`
	Name         string             `bson:"name" json:"name"`
	Email        string             `bson:"email" json:"email"`
	Password     string             `bson:"password" json:"-"`
	Role         string             `bson:"role" json:"role"`
	IsDemo       bool               `bson:"isDemo" json:"isDemo"`
	ProfileImage string             `bson:"profileImage,omitempty" json:"profileImage,omitempty"`
	CreatedAt    time.Time          `bson:"createdAt" json:"createdAt"`
	UpdatedAt    time.Time          `bson:"updatedAt" json:"updatedAt"`
}

type AuthUserDTO struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Email  string `json:"email"`
	Role   string `json:"role"`
	IsDemo bool   `json:"isDemo"`
}

func (u *User) ToDTO() AuthUserDTO {
	return AuthUserDTO{
		ID:     u.ID.Hex(),
		Name:   u.Name,
		Email:  u.Email,
		Role:   u.Role,
		IsDemo: u.IsDemo,
	}
}

type RevokedToken struct {
	ID        primitive.ObjectID `bson:"_id,omitempty" json:"_id"`
	JTI       string             `bson:"jti" json:"jti"`
	ExpiresAt time.Time          `bson:"expiresAt" json:"expiresAt"`
}

type EventRequirements struct {
	Activities              []string `bson:"activities" json:"activities"`
	Catering                string   `bson:"catering" json:"catering"`
	Venue                   string   `bson:"venue" json:"venue"`
	Equipment               []string `bson:"equipment" json:"equipment"`
	Special                 string   `bson:"special" json:"special"`
	BudgetPriorities        []string `bson:"budgetPriorities" json:"budgetPriorities"`
	EmergencyReservePercent float64  `bson:"emergencyReservePercent" json:"emergencyReservePercent"`
}

type VenueLayoutElement struct {
	ID       string   `bson:"id" json:"id"`
	Type     string   `bson:"type" json:"type"`
	Label    string   `bson:"label" json:"label"`
	X        float64  `bson:"x" json:"x"`
	Y        float64  `bson:"y" json:"y"`
	Width    float64  `bson:"width" json:"width"`
	Depth    float64  `bson:"depth" json:"depth"`
	Capacity *float64 `bson:"capacity,omitempty" json:"capacity,omitempty"`
}

type VenueLayout struct {
	WidthMeters float64              `bson:"widthMeters" json:"widthMeters"`
	DepthMeters float64              `bson:"depthMeters" json:"depthMeters"`
	Elements    []VenueLayoutElement `bson:"elements" json:"elements"`
}

func DefaultVenueLayout() VenueLayout {
	cap150 := 150.0
	return VenueLayout{
		WidthMeters: 30,
		DepthMeters: 20,
		Elements: []VenueLayoutElement{
			{ID: "el-stage", Type: "stage", Label: "Main Stage", X: 15, Y: 3, Width: 8, Depth: 4},
			{ID: "el-seating", Type: "seating", Label: "Primary Seating", X: 15, Y: 10, Width: 14, Depth: 7, Capacity: &cap150},
			{ID: "el-entrance", Type: "entrance", Label: "Main Entrance", X: 15, Y: 19, Width: 4, Depth: 1.5},
			{ID: "el-exit-em", Type: "emergency_exit", Label: "Emergency Exit A", X: 1, Y: 10, Width: 2, Depth: 2},
			{ID: "el-food", Type: "food_counter", Label: "Catering Counter", X: 26, Y: 10, Width: 3, Depth: 6},
			{ID: "el-equip", Type: "equipment", Label: "AV Control Desk", X: 5, Y: 15, Width: 3, Depth: 2},
		},
	}
}

type PostEventReport struct {
	ActualAttendance       int       `bson:"actualAttendance" json:"actualAttendance"`
	ActualExpenses         float64   `bson:"actualExpenses" json:"actualExpenses"`
	CompletedTasksCount    int       `bson:"completedTasksCount" json:"completedTasksCount"`
	DelaysNotes            string    `bson:"delaysNotes" json:"delaysNotes"`
	VendorPerformanceNotes string    `bson:"vendorPerformanceNotes" json:"vendorPerformanceNotes"`
	GuestFeedbackSummary   string    `bson:"guestFeedbackSummary" json:"guestFeedbackSummary"`
	IncidentsNotes         string    `bson:"incidentsNotes" json:"incidentsNotes"`
	OverallRating          float64   `bson:"overallRating" json:"overallRating"`
	Recommendations        []string  `bson:"recommendations" json:"recommendations"`
	SubmittedAt            time.Time `bson:"submittedAt" json:"submittedAt"`
}

type Event struct {
	ID                  primitive.ObjectID `bson:"_id,omitempty" json:"_id"`
	OwnerID             primitive.ObjectID `bson:"ownerId" json:"ownerId"`
	Name                string             `bson:"name" json:"name"`
	Category            string             `bson:"category" json:"category"`
	Description         string             `bson:"description" json:"description"`
	Date                time.Time          `bson:"date" json:"date"`
	DurationHours       float64            `bson:"durationHours" json:"durationHours"`
	StartTime           string             `bson:"startTime" json:"startTime"`
	EndTime             string             `bson:"endTime" json:"endTime"`
	Location            string             `bson:"location" json:"location"`
	IsOutdoor           bool               `bson:"isOutdoor" json:"isOutdoor"`
	GuestCount          int                `bson:"guestCount" json:"guestCount"`
	Budget              float64            `bson:"budget" json:"budget"`
	Currency            string             `bson:"currency" json:"currency"`
	Style               string             `bson:"style,omitempty" json:"style,omitempty"`
	Requirements        EventRequirements  `bson:"requirements" json:"requirements"`
	Status              string             `bson:"status" json:"status"`
	VerificationStatus  string             `bson:"verificationStatus" json:"verificationStatus"`
	VerificationSummary string             `bson:"verificationSummary,omitempty" json:"verificationSummary,omitempty"`
	LastOrchestrationAt *time.Time         `bson:"lastOrchestrationAt,omitempty" json:"lastOrchestrationAt,omitempty"`
	VenueLayout         VenueLayout        `bson:"venueLayout" json:"venueLayout"`
	PostEventReport     *PostEventReport   `bson:"postEventReport,omitempty" json:"postEventReport,omitempty"`
	CreatedAt           time.Time          `bson:"createdAt" json:"createdAt"`
	UpdatedAt           time.Time          `bson:"updatedAt" json:"updatedAt"`
}

type AgentExecution struct {
	ID                 primitive.ObjectID  `bson:"_id,omitempty" json:"_id"`
	EventID            primitive.ObjectID  `bson:"eventId" json:"eventId"`
	RunID              string              `bson:"runId" json:"runId"`
	AgentType          string              `bson:"agentType" json:"agentType"`
	Input              map[string]any      `bson:"input" json:"input"`
	Output             map[string]any      `bson:"output,omitempty" json:"output,omitempty"`
	Status             string              `bson:"status" json:"status"`
	DurationMs         int64               `bson:"durationMs" json:"durationMs"`
	ValidationFindings map[string]any      `bson:"validationFindings,omitempty" json:"validationFindings,omitempty"`
	RetryCount         int                 `bson:"retryCount" json:"retryCount"`
	CycleNumber        int                 `bson:"cycleNumber" json:"cycleNumber"`
	ParentExecutionID  *primitive.ObjectID `bson:"parentExecutionId,omitempty" json:"parentExecutionId,omitempty"`
	ErrorMessage       string              `bson:"errorMessage,omitempty" json:"errorMessage,omitempty"`
	CreatedAt          time.Time           `bson:"createdAt" json:"createdAt"`
	UpdatedAt          time.Time           `bson:"updatedAt" json:"updatedAt"`
}

type Task struct {
	ID                       primitive.ObjectID `bson:"_id,omitempty" json:"_id"`
	EventID                  primitive.ObjectID `bson:"eventId" json:"eventId"`
	ExternalID               string             `bson:"externalId" json:"externalId"`
	Title                    string             `bson:"title" json:"title"`
	Description              string             `bson:"description" json:"description"`
	Priority                 string             `bson:"priority" json:"priority"`
	AssignedRole             string             `bson:"assignedRole" json:"assignedRole"`
	Status                   string             `bson:"status" json:"status"`
	EstimatedDurationMinutes float64            `bson:"estimatedDurationMinutes" json:"estimatedDurationMinutes"`
	Deadline                 any                `bson:"deadline,omitempty" json:"deadline,omitempty"`
	Dependencies             []string           `bson:"dependencies" json:"dependencies"`
	Resources                []string           `bson:"resources" json:"resources"`
	CompletionCriteria       string             `bson:"completionCriteria" json:"completionCriteria"`
	Source                   string             `bson:"source" json:"source"`
	CreatedAt                time.Time          `bson:"createdAt" json:"createdAt"`
	UpdatedAt                time.Time          `bson:"updatedAt" json:"updatedAt"`
}

type ScheduleActivity struct {
	ID                 string   `bson:"id" json:"id"`
	Title              string   `bson:"title" json:"title"`
	Description        string   `bson:"description" json:"description"`
	Date               string   `bson:"date" json:"date"`
	StartTime          string   `bson:"startTime" json:"startTime"`
	EndTime            string   `bson:"endTime" json:"endTime"`
	DurationMinutes    float64  `bson:"durationMinutes" json:"durationMinutes"`
	AssignedRole       string   `bson:"assignedRole" json:"assignedRole"`
	Priority           string   `bson:"priority" json:"priority"`
	Dependencies       []string `bson:"dependencies" json:"dependencies"`
	ExclusiveResources []string `bson:"exclusiveResources" json:"exclusiveResources"`
	IsPreparation      bool     `bson:"isPreparation" json:"isPreparation"`
}

type ScheduleConflict struct {
	ActivityAID    string `bson:"activityAId" json:"activityAId"`
	ActivityBID    string `bson:"activityBId,omitempty" json:"activityBId,omitempty"`
	ActivityATitle string `bson:"activityATitle" json:"activityATitle"`
	ActivityBTitle string `bson:"activityBTitle,omitempty" json:"activityBTitle,omitempty"`
	Resource       string `bson:"resource,omitempty" json:"resource,omitempty"`
	Reason         string `bson:"reason" json:"reason"`
	Severity       string `bson:"severity" json:"severity"`
}

type ChecklistItem struct {
	StepID    string `bson:"stepId" json:"stepId"`
	TaskRef   string `bson:"taskRef" json:"taskRef"`
	Action    string `bson:"action" json:"action"`
	OwnerRole string `bson:"ownerRole" json:"ownerRole"`
	Completed bool   `bson:"completed" json:"completed"`
}

type Schedule struct {
	ID                 primitive.ObjectID `bson:"_id,omitempty" json:"_id"`
	EventID            primitive.ObjectID `bson:"eventId" json:"eventId"`
	Activities         []ScheduleActivity `bson:"activities" json:"activities"`
	Conflicts          []ScheduleConflict `bson:"conflicts" json:"conflicts"`
	ExecutionChecklist []ChecklistItem    `bson:"executionChecklist" json:"executionChecklist"`
	IsValid            bool               `bson:"isValid" json:"isValid"`
	LastValidatedAt    time.Time          `bson:"lastValidatedAt" json:"lastValidatedAt"`
	CreatedAt          time.Time          `bson:"createdAt" json:"createdAt"`
	UpdatedAt          time.Time          `bson:"updatedAt" json:"updatedAt"`
}

type BudgetCategoryItem struct {
	Category    string  `bson:"category" json:"category"`
	Allocated   float64 `bson:"allocated" json:"allocated"`
	Estimated   float64 `bson:"estimated" json:"estimated"`
	Actual      float64 `bson:"actual" json:"actual"`
	PriceSource string  `bson:"priceSource" json:"priceSource"`
	Flexible    bool    `bson:"flexible" json:"flexible"`
	Notes       string  `bson:"notes" json:"notes"`
}

type ExpenseItem struct {
	ID          string    `bson:"id" json:"id"`
	Category    string    `bson:"category" json:"category"`
	Title       string    `bson:"title" json:"title"`
	Amount      float64   `bson:"amount" json:"amount"`
	PriceSource string    `bson:"priceSource" json:"priceSource"`
	Date        time.Time `bson:"date" json:"date"`
	Notes       string    `bson:"notes,omitempty" json:"notes,omitempty"`
}

type ProposedAllocation struct {
	Category          string  `bson:"category" json:"category"`
	CurrentAllocated  float64 `bson:"currentAllocated" json:"currentAllocated"`
	ProposedAllocated float64 `bson:"proposedAllocated" json:"proposedAllocated"`
	Rationale         string  `bson:"rationale" json:"rationale"`
}

type PendingOptimization struct {
	OverspendingCategories []string             `bson:"overspendingCategories" json:"overspendingCategories"`
	OverspendAmount        float64              `bson:"overspendAmount" json:"overspendAmount"`
	ProposedAllocations    []ProposedAllocation `bson:"proposedAllocations" json:"proposedAllocations"`
	Summary                string               `bson:"summary" json:"summary"`
	CreatedAt              time.Time            `bson:"createdAt" json:"createdAt"`
}

type Budget struct {
	ID                  primitive.ObjectID   `bson:"_id,omitempty" json:"_id"`
	EventID             primitive.ObjectID   `bson:"eventId" json:"eventId"`
	Currency            string               `bson:"currency" json:"currency"`
	TotalBudget         float64              `bson:"totalBudget" json:"totalBudget"`
	AllocatedBudget     float64              `bson:"allocatedBudget" json:"allocatedBudget"`
	EstimatedExpenses   float64              `bson:"estimatedExpenses" json:"estimatedExpenses"`
	ActualExpenses      float64              `bson:"actualExpenses" json:"actualExpenses"`
	EmergencyReserve    float64              `bson:"emergencyReserve" json:"emergencyReserve"`
	Categories          []BudgetCategoryItem `bson:"categories" json:"categories"`
	Expenses            []ExpenseItem        `bson:"expenses" json:"expenses"`
	CostOptimizations   []string             `bson:"costOptimizations" json:"costOptimizations"`
	PendingOptimization *PendingOptimization `bson:"pendingOptimization,omitempty" json:"pendingOptimization"`
	CreatedAt           time.Time            `bson:"createdAt" json:"createdAt"`
	UpdatedAt           time.Time            `bson:"updatedAt" json:"updatedAt"`
}

type Guest struct {
	ID                        primitive.ObjectID `bson:"_id,omitempty" json:"_id"`
	EventID                   primitive.ObjectID `bson:"eventId" json:"eventId"`
	Name                      string             `bson:"name" json:"name"`
	Email                     string             `bson:"email" json:"email"`
	Group                     string             `bson:"group" json:"group"`
	RsvpStatus                string             `bson:"rsvpStatus" json:"rsvpStatus"`
	DietaryRequirements       string             `bson:"dietaryRequirements" json:"dietaryRequirements"`
	AccessibilityRequirements string             `bson:"accessibilityRequirements" json:"accessibilityRequirements"`
	InvitationID              string             `bson:"invitationId" json:"invitationId"`
	CheckInStatus             string             `bson:"checkInStatus" json:"checkInStatus"`
	CheckedInAt               *time.Time         `bson:"checkedInAt,omitempty" json:"checkedInAt,omitempty"`
	CreatedAt                 time.Time          `bson:"createdAt" json:"createdAt"`
	UpdatedAt                 time.Time          `bson:"updatedAt" json:"updatedAt"`
}

type VendorContact struct {
	Phone  string `bson:"phone" json:"phone"`
	Email  string `bson:"email" json:"email"`
	Person string `bson:"person" json:"person"`
}

type Vendor struct {
	ID           primitive.ObjectID `bson:"_id,omitempty" json:"_id"`
	EventID      primitive.ObjectID `bson:"eventId" json:"eventId"`
	Name         string             `bson:"name" json:"name"`
	Category     string             `bson:"category" json:"category"`
	Contact      VendorContact      `bson:"contact" json:"contact"`
	QuotedPrice  float64            `bson:"quotedPrice" json:"quotedPrice"`
	Currency     string             `bson:"currency" json:"currency"`
	Availability string             `bson:"availability" json:"availability"`
	Selected     bool               `bson:"selected" json:"selected"`
	Notes        string             `bson:"notes" json:"notes"`
	PriceSource  string             `bson:"priceSource" json:"priceSource"`
	CreatedAt    time.Time          `bson:"createdAt" json:"createdAt"`
	UpdatedAt    time.Time          `bson:"updatedAt" json:"updatedAt"`
}

type Risk struct {
	ID                primitive.ObjectID `bson:"_id,omitempty" json:"_id"`
	EventID           primitive.ObjectID `bson:"eventId" json:"eventId"`
	Title             string             `bson:"title" json:"title"`
	Category          string             `bson:"category" json:"category"`
	Description       string             `bson:"description" json:"description"`
	Probability       float64            `bson:"probability" json:"probability"`
	Impact            float64            `bson:"impact" json:"impact"`
	Severity          string             `bson:"severity" json:"severity"`
	AffectedTasks     []string           `bson:"affectedTasks" json:"affectedTasks"`
	Mitigation        string             `bson:"mitigation" json:"mitigation"`
	ContingencyAction string             `bson:"contingencyAction" json:"contingencyAction"`
	Source            string             `bson:"source" json:"source"`
	IsAssumption      bool               `bson:"isAssumption" json:"isAssumption"`
	Status            string             `bson:"status" json:"status"`
	CreatedAt         time.Time          `bson:"createdAt" json:"createdAt"`
	UpdatedAt         time.Time          `bson:"updatedAt" json:"updatedAt"`
}

type SimulationConstraints struct {
	GuestCount    int     `bson:"guestCount" json:"guestCount"`
	Budget        float64 `bson:"budget" json:"budget"`
	Date          string  `bson:"date" json:"date"`
	DurationHours float64 `bson:"durationHours" json:"durationHours"`
	Location      string  `bson:"location" json:"location"`
	IsOutdoor     bool    `bson:"isOutdoor" json:"isOutdoor"`
	CateringNotes string  `bson:"cateringNotes" json:"cateringNotes"`
	ResourceNotes string  `bson:"resourceNotes" json:"resourceNotes"`
}

type SimulationComparison struct {
	BudgetDelta             float64  `bson:"budgetDelta" json:"budgetDelta"`
	GuestDelta              int      `bson:"guestDelta" json:"guestDelta"`
	PerGuestBudgetOriginal  float64  `bson:"perGuestBudgetOriginal" json:"perGuestBudgetOriginal"`
	PerGuestBudgetSimulated float64  `bson:"perGuestBudgetSimulated" json:"perGuestBudgetSimulated"`
	Feasible                bool     `bson:"feasible" json:"feasible"`
	Warnings                []string `bson:"warnings" json:"warnings"`
	Summary                 string   `bson:"summary" json:"summary"`
}

type Simulation struct {
	ID                  primitive.ObjectID    `bson:"_id,omitempty" json:"_id"`
	EventID             primitive.ObjectID    `bson:"eventId" json:"eventId"`
	Name                string                `bson:"name" json:"name"`
	OriginalConstraints SimulationConstraints `bson:"originalConstraints" json:"originalConstraints"`
	ModifiedConstraints SimulationConstraints `bson:"modifiedConstraints" json:"modifiedConstraints"`
	GeneratedPlan       map[string]any        `bson:"generatedPlan,omitempty" json:"generatedPlan"`
	Comparison          *SimulationComparison `bson:"comparison,omitempty" json:"comparison"`
	Status              string                `bson:"status" json:"status"`
	ErrorMessage        string                `bson:"errorMessage,omitempty" json:"errorMessage,omitempty"`
	CreatedAt           time.Time             `bson:"createdAt" json:"createdAt"`
	UpdatedAt           time.Time             `bson:"updatedAt" json:"updatedAt"`
}

type ActivityLog struct {
	ID        primitive.ObjectID  `bson:"_id,omitempty" json:"_id"`
	EventID   *primitive.ObjectID `bson:"eventId,omitempty" json:"eventId"`
	UserID    primitive.ObjectID  `bson:"userId" json:"userId"`
	Actor     string              `bson:"actor" json:"actor"`
	Action    string              `bson:"action" json:"action"`
	Details   string              `bson:"details" json:"details"`
	Timestamp time.Time           `bson:"timestamp" json:"timestamp"`
}
