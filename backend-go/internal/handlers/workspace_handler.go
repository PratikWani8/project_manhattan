package handlers

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"

	"threeshots-backend/internal/agentclient"
	"threeshots-backend/internal/config"
	"threeshots-backend/internal/database"
	"threeshots-backend/internal/middleware"
	"threeshots-backend/internal/models"
	"threeshots-backend/internal/services"
	"threeshots-backend/internal/sockets"
	"threeshots-backend/internal/utils"
	agentv1 "threeshots-backend/proto/agentv1"
)

type WorkspaceHandler struct {
	cfg    *config.Config
	db     *database.DB
	client agentclient.Client
	sock   *sockets.Server
}

func NewWorkspaceHandler(cfg *config.Config, db *database.DB, client agentclient.Client, sock *sockets.Server) *WorkspaceHandler {
	return &WorkspaceHandler{cfg: cfg, db: db, client: client, sock: sock}
}

func randomHex(bytesLen int) string {
	b := make([]byte, bytesLen)
	_, _ = rand.Read(b)
	return strings.ToUpper(hex.EncodeToString(b))
}

// ===== TASKS =====

func (h *WorkspaceHandler) ListTasks(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	cur, err := h.db.Col(database.CollTasks).Find(ctx, bson.M{"eventId": event.ID}, options.Find().SetSort(bson.D{{Key: "createdAt", Value: 1}}))
	if err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	tasks := make([]models.Task, 0)
	_ = cur.All(ctx, &tasks)
	c.JSON(http.StatusOK, gin.H{"tasks": tasks})
}

func (h *WorkspaceHandler) CreateTask(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	var body struct {
		Title                    string   `json:"title"`
		Description              string   `json:"description"`
		Priority                 string   `json:"priority"`
		AssignedRole             string   `json:"assignedRole"`
		EstimatedDurationMinutes *float64 `json:"estimatedDurationMinutes"`
		Deadline                 *string  `json:"deadline"`
		Dependencies             []string `json:"dependencies"`
		Resources                []string `json:"resources"`
		CompletionCriteria       string   `json:"completionCriteria"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		utils.BadRequest(c, "Validation failed")
		return
	}
	body.Title = strings.TrimSpace(body.Title)
	if len(body.Title) < 2 || len(body.Title) > 200 {
		utils.BadRequest(c, "Task title must be 2-200 characters")
		return
	}
	if body.Priority == "" {
		body.Priority = "medium"
	}
	if !utils.Contains([]string{"critical", "high", "medium", "low"}, body.Priority) {
		utils.BadRequest(c, "Invalid task priority")
		return
	}
	if body.AssignedRole == "" {
		body.AssignedRole = "Event Coordinator"
	}
	dur := 60.0
	if body.EstimatedDurationMinutes != nil {
		dur = *body.EstimatedDurationMinutes
	}
	if dur < 5 || dur > 10080 {
		utils.BadRequest(c, "estimatedDurationMinutes must be between 5 and 10080")
		return
	}

	var deadline any
	if body.Deadline != nil && *body.Deadline != "" {
		if d, err := utils.ParseEventDate(*body.Deadline); err == nil {
			deadline = d
		}
	}

	now := time.Now().UTC()
	task := models.Task{
		ID:                       primitive.NewObjectID(),
		EventID:                  event.ID,
		ExternalID:               "M-" + randomHex(3),
		Title:                    body.Title,
		Description:              body.Description,
		Priority:                 body.Priority,
		AssignedRole:             strings.TrimSpace(body.AssignedRole),
		Status:                   "pending",
		EstimatedDurationMinutes: dur,
		Deadline:                 deadline,
		Dependencies:             nonNilSlice(body.Dependencies),
		Resources:                nonNilSlice(body.Resources),
		CompletionCriteria:       body.CompletionCriteria,
		Source:                   "manual",
		CreatedAt:                now,
		UpdatedAt:                now,
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()
	if _, err := h.db.Col(database.CollTasks).InsertOne(ctx, task); err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}

	if h.sock != nil {
		h.sock.EmitEventUpdate(event.ID.Hex(), "task:updated", map[string]any{"task": task})
	}
	c.JSON(http.StatusCreated, gin.H{"task": task})
}

func (h *WorkspaceHandler) UpdateTask(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	tid, err := primitive.ObjectIDFromHex(c.Param("taskId"))
	if err != nil {
		utils.BadRequest(c, "Invalid taskId format")
		return
	}

	var body struct {
		Title                    *string  `json:"title"`
		Description              *string  `json:"description"`
		Priority                 *string  `json:"priority"`
		AssignedRole             *string  `json:"assignedRole"`
		Status                   *string  `json:"status"`
		EstimatedDurationMinutes *float64 `json:"estimatedDurationMinutes"`
		Deadline                 *string  `json:"deadline"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		utils.BadRequest(c, "Validation failed")
		return
	}

	setDoc := bson.M{"updatedAt": time.Now().UTC()}
	if body.Title != nil {
		setDoc["title"] = strings.TrimSpace(*body.Title)
	}
	if body.Description != nil {
		setDoc["description"] = *body.Description
	}
	if body.Priority != nil {
		if !utils.Contains([]string{"critical", "high", "medium", "low"}, *body.Priority) {
			utils.BadRequest(c, "Invalid priority")
			return
		}
		setDoc["priority"] = *body.Priority
	}
	if body.AssignedRole != nil {
		setDoc["assignedRole"] = strings.TrimSpace(*body.AssignedRole)
	}
	if body.Status != nil {
		if !utils.Contains([]string{"pending", "in_progress", "completed", "blocked"}, *body.Status) {
			utils.BadRequest(c, "Invalid status")
			return
		}
		setDoc["status"] = *body.Status
	}
	if body.EstimatedDurationMinutes != nil {
		setDoc["estimatedDurationMinutes"] = *body.EstimatedDurationMinutes
	}
	if body.Deadline != nil && *body.Deadline != "" {
		if d, err := utils.ParseEventDate(*body.Deadline); err == nil {
			setDoc["deadline"] = d
		}
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var updated models.Task
	err = h.db.Col(database.CollTasks).FindOneAndUpdate(
		ctx,
		bson.M{"_id": tid, "eventId": event.ID},
		bson.M{"$set": setDoc},
		options.FindOneAndUpdate().SetReturnDocument(options.After),
	).Decode(&updated)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			utils.NotFound(c, "Task not found")
			return
		}
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}

	if h.sock != nil {
		h.sock.EmitEventUpdate(event.ID.Hex(), "task:updated", map[string]any{"task": updated})
	}
	c.JSON(http.StatusOK, gin.H{"task": updated})
}

// ===== SCHEDULE & CHECKLIST =====

func (h *WorkspaceHandler) GetSchedule(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var schedule models.Schedule
	err := h.db.Col(database.CollSchedules).FindOne(ctx, bson.M{"eventId": event.ID}).Decode(&schedule)
	if err == mongo.ErrNoDocuments {
		now := time.Now().UTC()
		schedule = models.Schedule{
			ID:                 primitive.NewObjectID(),
			EventID:            event.ID,
			Activities:         []models.ScheduleActivity{},
			Conflicts:          []models.ScheduleConflict{},
			ExecutionChecklist: []models.ChecklistItem{},
			IsValid:            true,
			LastValidatedAt:    now,
			CreatedAt:          now,
			UpdatedAt:          now,
		}
		_, _ = h.db.Col(database.CollSchedules).InsertOne(ctx, schedule)
	} else if err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"schedule": schedule})
}

func (h *WorkspaceHandler) UpdateSchedule(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	user, _ := middleware.GetAuthUser(c)

	var body struct {
		Activities []models.ScheduleActivity `json:"activities"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		utils.BadRequest(c, "Validation failed")
		return
	}
	if body.Activities == nil {
		body.Activities = []models.ScheduleActivity{}
	}
	for i := range body.Activities {
		a := &body.Activities[i]
		if a.ID == "" || strings.TrimSpace(a.Title) == "" || !utils.DateOnlyRe.MatchString(a.Date) || !utils.HHMMRegex.MatchString(a.StartTime) || !utils.HHMMRegex.MatchString(a.EndTime) || a.DurationMinutes < 1 {
			utils.BadRequest(c, "Invalid schedule activity format")
			return
		}
		if a.AssignedRole == "" {
			a.AssignedRole = "Coordinator"
		}
		if a.Priority == "" {
			a.Priority = "medium"
		}
		a.Dependencies = nonNilSlice(a.Dependencies)
		a.ExclusiveResources = nonNilSlice(a.ExclusiveResources)
	}

	conflicts := utils.ValidateSchedule(body.Activities, event.StartTime, event.EndTime)
	now := time.Now().UTC()

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var schedule models.Schedule
	err := h.db.Col(database.CollSchedules).FindOneAndUpdate(
		ctx,
		bson.M{"eventId": event.ID},
		bson.M{
			"$set": bson.M{
				"eventId":         event.ID,
				"activities":      body.Activities,
				"conflicts":       conflicts,
				"isValid":         len(conflicts) == 0,
				"lastValidatedAt": now,
				"updatedAt":       now,
			},
			"$setOnInsert": bson.M{
				"_id":                primitive.NewObjectID(),
				"executionChecklist": []models.ChecklistItem{},
				"createdAt":          now,
			},
		},
		options.FindOneAndUpdate().SetUpsert(true).SetReturnDocument(options.After),
	).Decode(&schedule)
	if err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}

	if len(conflicts) > 0 && event.VerificationStatus == "verified" {
		_, _ = h.db.Col(database.CollEvents).UpdateOne(ctx, bson.M{"_id": event.ID}, bson.M{"$set": bson.M{
			"verificationStatus":  "requires_manual_review",
			"verificationSummary": fmt.Sprintf("Schedule edited with %d deterministic conflict(s).", len(conflicts)),
			"updatedAt":           now,
		}})
	}

	if h.sock != nil {
		h.sock.EmitEventUpdate(event.ID.Hex(), "plan:updated", map[string]any{"scheduleUpdated": true})
	}
	services.LogActivity(ctx, h.db, &event.ID, user.ID, user.Name, "SCHEDULE_UPDATED",
		fmt.Sprintf("Updated schedule (%d activities, %d conflict(s)).", len(body.Activities), len(conflicts)))

	c.JSON(http.StatusOK, gin.H{"schedule": schedule})
}

func (h *WorkspaceHandler) ToggleChecklist(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	stepID := c.Param("stepId")
	if !utils.StepIDRegex.MatchString(stepID) {
		utils.BadRequest(c, "Invalid checklist stepId format")
		return
	}

	var body struct {
		Completed *bool `json:"completed"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || body.Completed == nil {
		utils.BadRequest(c, "Validation failed")
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var schedule models.Schedule
	if err := h.db.Col(database.CollSchedules).FindOne(ctx, bson.M{"eventId": event.ID}).Decode(&schedule); err != nil {
		utils.NotFound(c, "Schedule not found")
		return
	}

	found := false
	for i := range schedule.ExecutionChecklist {
		if schedule.ExecutionChecklist[i].StepID == stepID {
			schedule.ExecutionChecklist[i].Completed = *body.Completed
			found = true
			break
		}
	}
	if !found {
		utils.NotFound(c, "Checklist step not found")
		return
	}

	_, _ = h.db.Col(database.CollSchedules).UpdateOne(ctx, bson.M{"eventId": event.ID}, bson.M{
		"$set": bson.M{"executionChecklist": schedule.ExecutionChecklist, "updatedAt": time.Now().UTC()},
	})
	c.JSON(http.StatusOK, gin.H{"checklist": schedule.ExecutionChecklist})
}

func (h *WorkspaceHandler) ValidateScheduleEndpoint(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var schedule models.Schedule
	if err := h.db.Col(database.CollSchedules).FindOne(ctx, bson.M{"eventId": event.ID}).Decode(&schedule); err != nil {
		utils.NotFound(c, "Schedule not found")
		return
	}

	conflicts := utils.ValidateSchedule(schedule.Activities, event.StartTime, event.EndTime)
	now := time.Now().UTC()
	isValid := len(conflicts) == 0
	_, _ = h.db.Col(database.CollSchedules).UpdateOne(ctx, bson.M{"eventId": event.ID}, bson.M{
		"$set": bson.M{"conflicts": conflicts, "isValid": isValid, "lastValidatedAt": now, "updatedAt": now},
	})

	c.JSON(http.StatusOK, gin.H{
		"isValid":         isValid,
		"conflicts":       conflicts,
		"lastValidatedAt": now,
	})
}

// ===== BUDGET & EXPENSES =====

func (h *WorkspaceHandler) GetBudget(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var budget models.Budget
	if err := h.db.Col(database.CollBudgets).FindOne(ctx, bson.M{"eventId": event.ID}).Decode(&budget); err != nil {
		utils.NotFound(c, "Budget not found")
		return
	}
	c.JSON(http.StatusOK, gin.H{"budget": budget})
}

func (h *WorkspaceHandler) UpdateBudget(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	var body struct {
		TotalBudget      *float64                    `json:"totalBudget"`
		EmergencyReserve *float64                    `json:"emergencyReserve"`
		Categories       []models.BudgetCategoryItem `json:"categories"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		utils.BadRequest(c, "Validation failed")
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var budget models.Budget
	if err := h.db.Col(database.CollBudgets).FindOne(ctx, bson.M{"eventId": event.ID}).Decode(&budget); err != nil {
		utils.NotFound(c, "Budget not found")
		return
	}

	if body.TotalBudget != nil {
		if *body.TotalBudget < 0 {
			utils.BadRequest(c, "Total budget must be non-negative")
			return
		}
		if body.Categories == nil && budget.AllocatedBudget > *body.TotalBudget+0.01 {
			utils.BadRequest(c, fmt.Sprintf("New total budget (%.2f) is below currently allocated total (%.2f). Run Budget Optimizer first.", *body.TotalBudget, budget.AllocatedBudget))
			return
		}
		budget.TotalBudget = *body.TotalBudget
		_, _ = h.db.Col(database.CollEvents).UpdateOne(ctx, bson.M{"_id": event.ID}, bson.M{"$set": bson.M{"budget": *body.TotalBudget, "updatedAt": time.Now().UTC()}})
	}

	if body.Categories != nil {
		var nextAllocated, nextEstimated float64
		var reserve float64
		nextCats := make([]models.BudgetCategoryItem, 0, len(body.Categories))
		for _, incoming := range body.Categories {
			if !utils.Contains(models.BudgetCategories, incoming.Category) || incoming.Allocated < 0 || incoming.Estimated < 0 {
				utils.BadRequest(c, "Invalid budget category entry")
				return
			}
			actual := incoming.Actual
			for _, ex := range budget.Categories {
				if ex.Category == incoming.Category {
					actual = ex.Actual
					break
				}
			}
			ps := incoming.PriceSource
			if ps == "" {
				ps = "user_provided"
			}
			nextCats = append(nextCats, models.BudgetCategoryItem{
				Category:    incoming.Category,
				Allocated:   incoming.Allocated,
				Estimated:   incoming.Estimated,
				Actual:      actual,
				PriceSource: ps,
				Flexible:    incoming.Flexible,
				Notes:       incoming.Notes,
			})
			nextAllocated += incoming.Allocated
			nextEstimated += incoming.Estimated
			if incoming.Category == "Emergency reserve" {
				reserve = incoming.Allocated
			}
		}
		if nextAllocated > budget.TotalBudget+0.01 {
			utils.BadRequest(c, fmt.Sprintf("Allocated total (%.2f) exceeds total budget (%.2f). Use Budget Optimizer or reduce allocations.", nextAllocated, budget.TotalBudget))
			return
		}
		budget.Categories = nextCats
		budget.AllocatedBudget = utils.Round2(nextAllocated)
		budget.EstimatedExpenses = utils.Round2(nextEstimated)
		budget.EmergencyReserve = reserve
	} else if body.EmergencyReserve != nil {
		budget.EmergencyReserve = *body.EmergencyReserve
	}

	budget.UpdatedAt = time.Now().UTC()
	_, _ = h.db.Col(database.CollBudgets).ReplaceOne(ctx, bson.M{"eventId": event.ID}, budget)
	if h.sock != nil {
		h.sock.EmitEventUpdate(event.ID.Hex(), "budget:updated", map[string]any{"budget": budget})
	}
	c.JSON(http.StatusOK, gin.H{"budget": budget})
}

func (h *WorkspaceHandler) OptimizeBudget(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	user, _ := middleware.GetAuthUser(c)

	var body struct {
		Action            string   `json:"action"`
		TargetTotalBudget *float64 `json:"targetTotalBudget"`
	}
	_ = c.ShouldBindJSON(&body)
	if body.Action == "" {
		body.Action = "propose"
	}
	if !utils.Contains([]string{"propose", "approve", "reject"}, body.Action) {
		utils.BadRequest(c, "Invalid optimize action")
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var budget models.Budget
	if err := h.db.Col(database.CollBudgets).FindOne(ctx, bson.M{"eventId": event.ID}).Decode(&budget); err != nil {
		utils.NotFound(c, "Budget not found")
		return
	}

	switch body.Action {
	case "approve":
		if budget.PendingOptimization == nil {
			utils.BadRequest(c, "No pending optimization proposal to approve")
			return
		}
		for _, prop := range budget.PendingOptimization.ProposedAllocations {
			for i := range budget.Categories {
				if budget.Categories[i].Category == prop.Category {
					budget.Categories[i].Allocated = prop.ProposedAllocated
					if budget.Categories[i].Estimated > prop.ProposedAllocated {
						budget.Categories[i].Estimated = prop.ProposedAllocated
					}
					budget.Categories[i].Notes = prop.Rationale
					break
				}
			}
		}
		var alloc, est float64
		for _, cat := range budget.Categories {
			alloc += cat.Allocated
			est += cat.Estimated
		}
		budget.AllocatedBudget = utils.Round2(alloc)
		budget.EstimatedExpenses = utils.Round2(est)
		budget.PendingOptimization = nil
		budget.UpdatedAt = time.Now().UTC()
		_, _ = h.db.Col(database.CollBudgets).ReplaceOne(ctx, bson.M{"eventId": event.ID}, budget)
		if h.sock != nil {
			h.sock.EmitEventUpdate(event.ID.Hex(), "budget:updated", map[string]any{"budget": budget})
		}
		services.LogActivity(ctx, h.db, &event.ID, user.ID, user.Name, "BUDGET_OPTIMIZATION_APPROVED",
			fmt.Sprintf("Approved budget optimization proposal. New allocated total: %.2f.", budget.AllocatedBudget))
		c.JSON(http.StatusOK, gin.H{"budget": budget, "status": "approved"})

	case "reject":
		budget.PendingOptimization = nil
		budget.UpdatedAt = time.Now().UTC()
		_, _ = h.db.Col(database.CollBudgets).UpdateOne(ctx, bson.M{"eventId": event.ID}, bson.M{"$set": bson.M{"pendingOptimization": nil, "updatedAt": budget.UpdatedAt}})
		c.JSON(http.StatusOK, gin.H{"budget": budget, "status": "rejected"})

	default:
		effective := budget.TotalBudget
		if body.TargetTotalBudget != nil {
			effective = *body.TargetTotalBudget
		}
		proposal := utils.BuildBudgetOptimizationProposal(budget.Categories, effective)
		if proposal == nil {
			c.JSON(http.StatusOK, gin.H{
				"budget":   budget,
				"proposal": nil,
				"message":  "Current allocations are already within the total budget.",
			})
			return
		}
		budget.PendingOptimization = proposal
		budget.UpdatedAt = time.Now().UTC()
		_, _ = h.db.Col(database.CollBudgets).UpdateOne(ctx, bson.M{"eventId": event.ID}, bson.M{"$set": bson.M{"pendingOptimization": proposal, "updatedAt": budget.UpdatedAt}})
		c.JSON(http.StatusOK, gin.H{"budget": budget, "proposal": proposal, "requiresApproval": true})
	}
}

func (h *WorkspaceHandler) AddExpense(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	user, _ := middleware.GetAuthUser(c)

	var body struct {
		Category    string  `json:"category"`
		Title       string  `json:"title"`
		Amount      float64 `json:"amount"`
		PriceSource string  `json:"priceSource"`
		Notes       string  `json:"notes"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		utils.BadRequest(c, "Validation failed")
		return
	}
	if !utils.Contains(models.BudgetCategories, body.Category) || strings.TrimSpace(body.Title) == "" || body.Amount < 0 {
		utils.BadRequest(c, "Validation failed")
		return
	}
	if body.PriceSource == "" {
		body.PriceSource = "user_provided"
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var budget models.Budget
	if err := h.db.Col(database.CollBudgets).FindOne(ctx, bson.M{"eventId": event.ID}).Decode(&budget); err != nil {
		utils.NotFound(c, "Budget not found")
		return
	}

	exp := models.ExpenseItem{
		ID:          "exp_" + strings.ToLower(randomHex(4)),
		Category:    body.Category,
		Title:       strings.TrimSpace(body.Title),
		Amount:      body.Amount,
		PriceSource: body.PriceSource,
		Date:        time.Now().UTC(),
		Notes:       body.Notes,
	}
	budget.Expenses = append(budget.Expenses, exp)
	for i := range budget.Categories {
		if budget.Categories[i].Category == body.Category {
			budget.Categories[i].Actual = utils.Round2(budget.Categories[i].Actual + body.Amount)
			break
		}
	}
	var actualSum float64
	for _, e := range budget.Expenses {
		actualSum += e.Amount
	}
	budget.ActualExpenses = utils.Round2(actualSum)
	budget.UpdatedAt = time.Now().UTC()

	_, _ = h.db.Col(database.CollBudgets).ReplaceOne(ctx, bson.M{"eventId": event.ID}, budget)
	if h.sock != nil {
		h.sock.EmitEventUpdate(event.ID.Hex(), "budget:updated", map[string]any{"budget": budget})
	}
	services.LogActivity(ctx, h.db, &event.ID, user.ID, user.Name, "EXPENSE_RECORDED",
		fmt.Sprintf("Logged expense %q (%.2f %s) under %s.", exp.Title, exp.Amount, budget.Currency, exp.Category))

	c.JSON(http.StatusCreated, gin.H{"budget": budget, "expense": exp})
}

// ===== GUESTS & QR CHECK-IN =====

func (h *WorkspaceHandler) ListGuests(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	cur, err := h.db.Col(database.CollGuests).Find(ctx, bson.M{"eventId": event.ID}, options.Find().SetSort(bson.D{{Key: "createdAt", Value: -1}}))
	if err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	guests := make([]models.Guest, 0)
	_ = cur.All(ctx, &guests)
	c.JSON(http.StatusOK, gin.H{"guests": guests})
}

func (h *WorkspaceHandler) CreateGuest(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	var body struct {
		Name                      string `json:"name"`
		Email                     string `json:"email"`
		Group                     string `json:"group"`
		RsvpStatus                string `json:"rsvpStatus"`
		DietaryRequirements       string `json:"dietaryRequirements"`
		AccessibilityRequirements string `json:"accessibilityRequirements"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		utils.BadRequest(c, "Validation failed")
		return
	}
	body.Name = strings.TrimSpace(body.Name)
	body.Email = strings.ToLower(strings.TrimSpace(body.Email))
	if body.Name == "" || !utils.EmailRegex.MatchString(body.Email) {
		utils.BadRequest(c, "Validation failed")
		return
	}
	if body.Group == "" {
		body.Group = "General"
	}
	if body.RsvpStatus == "" {
		body.RsvpStatus = "invited"
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var existing models.Guest
	if err := h.db.Col(database.CollGuests).FindOne(ctx, bson.M{"eventId": event.ID, "email": body.Email}).Decode(&existing); err == nil {
		utils.Conflict(c, "Guest with this email is already registered for this event")
		return
	}

	evHex := event.ID.Hex()
	invID := fmt.Sprintf("TS-%s-%s", strings.ToUpper(evHex[len(evHex)-5:]), randomHex(4))
	now := time.Now().UTC()
	guest := models.Guest{
		ID:                        primitive.NewObjectID(),
		EventID:                   event.ID,
		Name:                      body.Name,
		Email:                     body.Email,
		Group:                     body.Group,
		RsvpStatus:                body.RsvpStatus,
		DietaryRequirements:       body.DietaryRequirements,
		AccessibilityRequirements: body.AccessibilityRequirements,
		InvitationID:              invID,
		CheckInStatus:             "not_checked_in",
		CreatedAt:                 now,
		UpdatedAt:                 now,
	}
	if _, err := h.db.Col(database.CollGuests).InsertOne(ctx, guest); err != nil {
		if mongo.IsDuplicateKeyError(err) {
			utils.Conflict(c, "Guest with this email is already registered for this event")
			return
		}
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"guest": guest})
}

func (h *WorkspaceHandler) UpdateGuest(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	gid, err := primitive.ObjectIDFromHex(c.Param("guestId"))
	if err != nil {
		utils.BadRequest(c, "Invalid guestId format")
		return
	}

	var raw map[string]any
	if err := c.ShouldBindJSON(&raw); err != nil {
		utils.BadRequest(c, "Validation failed")
		return
	}
	allowed := map[string]bool{
		"name": true, "email": true, "group": true, "rsvpStatus": true,
		"dietaryRequirements": true, "accessibilityRequirements": true,
	}
	setDoc := bson.M{"updatedAt": time.Now().UTC()}
	for k, v := range raw {
		if allowed[k] {
			setDoc[k] = v
		}
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()
	var guest models.Guest
	err = h.db.Col(database.CollGuests).FindOneAndUpdate(
		ctx,
		bson.M{"_id": gid, "eventId": event.ID},
		bson.M{"$set": setDoc},
		options.FindOneAndUpdate().SetReturnDocument(options.After),
	).Decode(&guest)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			utils.NotFound(c, "Guest not found")
			return
		}
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"guest": guest})
}

func (h *WorkspaceHandler) CheckInGuest(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	user, _ := middleware.GetAuthUser(c)

	var body struct {
		InvitationID string `json:"invitationId"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || len(strings.TrimSpace(body.InvitationID)) < 4 {
		utils.BadRequest(c, "Validation failed")
		return
	}
	invID := strings.TrimSpace(body.InvitationID)

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var guest models.Guest
	if err := h.db.Col(database.CollGuests).FindOne(ctx, bson.M{"eventId": event.ID, "invitationId": invID}).Decode(&guest); err != nil {
		utils.NotFound(c, "Invalid QR invitation ID for this event")
		return
	}

	if guest.CheckInStatus == "checked_in" {
		ts := ""
		if guest.CheckedInAt != nil {
			ts = guest.CheckedInAt.UTC().Format(time.RFC3339)
		}
		c.JSON(http.StatusConflict, gin.H{
			"error": fmt.Sprintf("Duplicate check-in blocked: %s already checked in at %s", guest.Name, ts),
			"guest": guest,
		})
		return
	}

	now := time.Now().UTC()
	nextRSVP := guest.RsvpStatus
	if nextRSVP == "invited" || nextRSVP == "pending" {
		nextRSVP = "confirmed"
	}
	guest.CheckInStatus = "checked_in"
	guest.CheckedInAt = &now
	guest.RsvpStatus = nextRSVP
	guest.UpdatedAt = now

	_, _ = h.db.Col(database.CollGuests).UpdateOne(ctx, bson.M{"_id": guest.ID}, bson.M{"$set": bson.M{
		"checkInStatus": "checked_in",
		"checkedInAt":   now,
		"rsvpStatus":    nextRSVP,
		"updatedAt":     now,
	}})

	services.LogActivity(ctx, h.db, &event.ID, user.ID, user.Name, "GUEST_CHECKED_IN",
		fmt.Sprintf("Checked in %s (%s).", guest.Name, guest.InvitationID))

	c.JSON(http.StatusOK, gin.H{
		"guest":   guest,
		"message": guest.Name + " checked in successfully",
	})
}

// ===== VENDORS =====

func (h *WorkspaceHandler) ListVendors(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	cur, err := h.db.Col(database.CollVendors).Find(ctx, bson.M{"eventId": event.ID}, options.Find().SetSort(bson.D{{Key: "createdAt", Value: -1}}))
	if err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	vendors := make([]models.Vendor, 0)
	_ = cur.All(ctx, &vendors)
	c.JSON(http.StatusOK, gin.H{"vendors": vendors})
}

func (h *WorkspaceHandler) CreateVendor(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	var body struct {
		Name         string               `json:"name"`
		Category     string               `json:"category"`
		Contact      models.VendorContact `json:"contact"`
		QuotedPrice  float64              `json:"quotedPrice"`
		Currency     string               `json:"currency"`
		Availability string               `json:"availability"`
		Selected     bool                 `json:"selected"`
		Notes        string               `json:"notes"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		utils.BadRequest(c, "Validation failed")
		return
	}
	body.Name = strings.TrimSpace(body.Name)
	if len(body.Name) < 2 || !utils.Contains(models.VendorCategories, body.Category) || body.QuotedPrice < 0 {
		utils.BadRequest(c, "Validation failed")
		return
	}
	if body.Currency == "" {
		body.Currency = "INR"
	}
	if body.Availability == "" {
		body.Availability = "unverified"
	}
	now := time.Now().UTC()
	vendor := models.Vendor{
		ID:           primitive.NewObjectID(),
		EventID:      event.ID,
		Name:         body.Name,
		Category:     body.Category,
		Contact:      body.Contact,
		QuotedPrice:  body.QuotedPrice,
		Currency:     body.Currency,
		Availability: body.Availability,
		Selected:     body.Selected,
		Notes:        body.Notes,
		PriceSource:  "user_provided",
		CreatedAt:    now,
		UpdatedAt:    now,
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()
	if _, err := h.db.Col(database.CollVendors).InsertOne(ctx, vendor); err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"vendor": vendor})
}

func (h *WorkspaceHandler) UpdateVendor(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	vid, err := primitive.ObjectIDFromHex(c.Param("vendorId"))
	if err != nil {
		utils.BadRequest(c, "Invalid vendorId format")
		return
	}
	var raw map[string]any
	if err := c.ShouldBindJSON(&raw); err != nil {
		utils.BadRequest(c, "Validation failed")
		return
	}
	allowed := map[string]bool{
		"name": true, "category": true, "contact": true, "quotedPrice": true,
		"currency": true, "availability": true, "selected": true, "notes": true,
	}
	setDoc := bson.M{"updatedAt": time.Now().UTC()}
	for k, v := range raw {
		if allowed[k] {
			setDoc[k] = v
		}
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()
	var vendor models.Vendor
	err = h.db.Col(database.CollVendors).FindOneAndUpdate(
		ctx,
		bson.M{"_id": vid, "eventId": event.ID},
		bson.M{"$set": setDoc},
		options.FindOneAndUpdate().SetReturnDocument(options.After),
	).Decode(&vendor)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			utils.NotFound(c, "Vendor not found")
			return
		}
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"vendor": vendor})
}

func (h *WorkspaceHandler) DeleteVendor(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	vid, err := primitive.ObjectIDFromHex(c.Param("vendorId"))
	if err != nil {
		utils.BadRequest(c, "Invalid vendorId format")
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()
	res, err := h.db.Col(database.CollVendors).DeleteOne(ctx, bson.M{"_id": vid, "eventId": event.ID})
	if err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	if res.DeletedCount == 0 {
		utils.NotFound(c, "Vendor not found")
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Vendor removed"})
}

// ===== RISKS =====

func (h *WorkspaceHandler) ListRisks(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	filter := bson.M{"eventId": event.ID}
	if sev := c.Query("severity"); sev != "" {
		if !utils.Contains([]string{"low", "medium", "high", "critical"}, sev) {
			utils.BadRequest(c, "Invalid severity filter")
			return
		}
		filter["severity"] = sev
	}
	if st := c.Query("status"); st != "" {
		if !utils.Contains([]string{"open", "mitigated", "accepted", "resolved"}, st) {
			utils.BadRequest(c, "Invalid status filter")
			return
		}
		filter["status"] = st
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()
	cur, err := h.db.Col(database.CollRisks).Find(ctx, filter, options.Find().SetSort(bson.D{{Key: "impact", Value: -1}, {Key: "probability", Value: -1}}))
	if err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	risks := make([]models.Risk, 0)
	_ = cur.All(ctx, &risks)
	c.JSON(http.StatusOK, gin.H{"risks": risks})
}

func (h *WorkspaceHandler) UpdateRisk(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	rid, err := primitive.ObjectIDFromHex(c.Param("riskId"))
	if err != nil {
		utils.BadRequest(c, "Invalid riskId format")
		return
	}
	var body struct {
		Status            *string `json:"status"`
		Mitigation        *string `json:"mitigation"`
		ContingencyAction *string `json:"contingencyAction"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		utils.BadRequest(c, "Validation failed")
		return
	}
	setDoc := bson.M{"updatedAt": time.Now().UTC()}
	if body.Status != nil {
		if !utils.Contains([]string{"open", "mitigated", "accepted", "resolved"}, *body.Status) {
			utils.BadRequest(c, "Invalid status")
			return
		}
		setDoc["status"] = *body.Status
	}
	if body.Mitigation != nil {
		setDoc["mitigation"] = *body.Mitigation
	}
	if body.ContingencyAction != nil {
		setDoc["contingencyAction"] = *body.ContingencyAction
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()
	var risk models.Risk
	err = h.db.Col(database.CollRisks).FindOneAndUpdate(
		ctx,
		bson.M{"_id": rid, "eventId": event.ID},
		bson.M{"$set": setDoc},
		options.FindOneAndUpdate().SetReturnDocument(options.After),
	).Decode(&risk)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			utils.NotFound(c, "Risk not found")
			return
		}
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"risk": risk})
}

// ===== SIMULATIONS (via Rust gRPC) =====

func (h *WorkspaceHandler) CreateSimulation(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	user, _ := middleware.GetAuthUser(c)
	if h.client == nil {
		utils.JSONError(c, http.StatusServiceUnavailable, "Agent runtime is unavailable")
		return
	}

	var body struct {
		Name          string  `json:"name"`
		GuestCount    int     `json:"guestCount"`
		Budget        float64 `json:"budget"`
		Date          string  `json:"date"`
		DurationHours float64 `json:"durationHours"`
		Location      string  `json:"location"`
		IsOutdoor     bool    `json:"isOutdoor"`
		CateringNotes string  `json:"cateringNotes"`
		ResourceNotes string  `json:"resourceNotes"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		utils.BadRequest(c, "Validation failed")
		return
	}
	if len(strings.TrimSpace(body.Name)) < 2 || body.GuestCount < 1 || body.Budget < 0 || body.DurationHours < 0.5 || len(strings.TrimSpace(body.Location)) < 2 {
		utils.BadRequest(c, "Validation failed")
		return
	}

	orig := models.SimulationConstraints{
		GuestCount:    event.GuestCount,
		Budget:        event.Budget,
		Date:          event.Date.UTC().Format("2006-01-02"),
		DurationHours: event.DurationHours,
		Location:      event.Location,
		IsOutdoor:     event.IsOutdoor,
		CateringNotes: event.Requirements.Catering,
		ResourceNotes: strings.Join(event.Requirements.Equipment, ", "),
	}
	mod := models.SimulationConstraints{
		GuestCount:    body.GuestCount,
		Budget:        body.Budget,
		Date:          body.Date,
		DurationHours: body.DurationHours,
		Location:      body.Location,
		IsOutdoor:     body.IsOutdoor,
		CateringNotes: body.CateringNotes,
		ResourceNotes: body.ResourceNotes,
	}

	now := time.Now().UTC()
	sim := models.Simulation{
		ID:                  primitive.NewObjectID(),
		EventID:             event.ID,
		Name:                strings.TrimSpace(body.Name),
		OriginalConstraints: orig,
		ModifiedConstraints: mod,
		Status:              "running",
		CreatedAt:           now,
		UpdatedAt:           now,
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 190*time.Second)
	defer cancel()
	_, _ = h.db.Col(database.CollSimulations).InsertOne(ctx, sim)

	resp, err := h.client.RunSimulation(ctx, &agentv1.RunSimulationRequest{
		EventId:        event.ID.Hex(),
		SimulationName: sim.Name,
		BaseEvent:      buildEventBriefProto(event),
		OriginalConstraints: &agentv1.SimulationConstraints{
			GuestCount:    int32(orig.GuestCount),
			Budget:        orig.Budget,
			Date:          orig.Date,
			DurationHours: orig.DurationHours,
			Location:      orig.Location,
			IsOutdoor:     orig.IsOutdoor,
			CateringNotes: orig.CateringNotes,
			ResourceNotes: orig.ResourceNotes,
		},
		ModifiedConstraints: &agentv1.SimulationConstraints{
			GuestCount:    int32(mod.GuestCount),
			Budget:        mod.Budget,
			Date:          mod.Date,
			DurationHours: mod.DurationHours,
			Location:      mod.Location,
			IsOutdoor:     mod.IsOutdoor,
			CateringNotes: mod.CateringNotes,
			ResourceNotes: mod.ResourceNotes,
		},
	})
	if err != nil {
		_, _ = h.db.Col(database.CollSimulations).UpdateOne(context.Background(), bson.M{"_id": sim.ID}, bson.M{"$set": bson.M{
			"status":       "failed",
			"errorMessage": err.Error(),
			"updatedAt":    time.Now().UTC(),
		}})
		code, msg := grpcStatusToHTTP(err)
		utils.JSONError(c, code, msg)
		return
	}

	var genPlan map[string]any
	_ = json.Unmarshal([]byte(resp.GeneratedPlanJson), &genPlan)
	var comp models.SimulationComparison
	_ = json.Unmarshal([]byte(resp.ComparisonJson), &comp)
	if comp.Warnings == nil {
		comp.Warnings = []string{}
	}

	sim.GeneratedPlan = genPlan
	sim.Comparison = &comp
	sim.Status = "completed"
	sim.UpdatedAt = time.Now().UTC()

	_, _ = h.db.Col(database.CollSimulations).ReplaceOne(ctx, bson.M{"_id": sim.ID}, sim)
	if h.sock != nil {
		h.sock.EmitEventUpdate(event.ID.Hex(), "simulation:completed", map[string]any{
			"simulationId": sim.ID.Hex(),
			"status":       sim.Status,
			"feasible":     resp.Feasible,
		})
	}
	feasLabel := "Constrained"
	if resp.Feasible {
		feasLabel = "Feasible"
	}
	services.LogActivity(ctx, h.db, &event.ID, user.ID, "Simulation Lab", "SIMULATION_COMPLETED",
		fmt.Sprintf("Simulation %q completed (%s).", sim.Name, feasLabel))

	c.JSON(http.StatusCreated, gin.H{"simulation": sim})
}

func (h *WorkspaceHandler) ListSimulations(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()
	cur, err := h.db.Col(database.CollSimulations).Find(ctx, bson.M{"eventId": event.ID}, options.Find().SetSort(bson.D{{Key: "createdAt", Value: -1}}))
	if err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	sims := make([]models.Simulation, 0)
	_ = cur.All(ctx, &sims)
	c.JSON(http.StatusOK, gin.H{"simulations": sims})
}

func (h *WorkspaceHandler) GetSimulation(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	sid, err := primitive.ObjectIDFromHex(c.Param("simulationId"))
	if err != nil {
		utils.BadRequest(c, "Invalid simulationId format")
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()
	var sim models.Simulation
	if err := h.db.Col(database.CollSimulations).FindOne(ctx, bson.M{"_id": sid, "eventId": event.ID}).Decode(&sim); err != nil {
		utils.NotFound(c, "Simulation not found")
		return
	}
	c.JSON(http.StatusOK, gin.H{"simulation": sim})
}

func (h *WorkspaceHandler) ApplySimulation(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	user, _ := middleware.GetAuthUser(c)
	sid, err := primitive.ObjectIDFromHex(c.Param("simulationId"))
	if err != nil {
		utils.BadRequest(c, "Invalid simulationId format")
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	var sim models.Simulation
	if err := h.db.Col(database.CollSimulations).FindOne(ctx, bson.M{"_id": sid, "eventId": event.ID}).Decode(&sim); err != nil || sim.GeneratedPlan == nil {
		utils.NotFound(c, "Completed simulation not found")
		return
	}
	if sim.Status != "completed" {
		utils.Conflict(c, fmt.Sprintf("Simulation cannot be applied from status %q. Only completed simulations can be applied once.", sim.Status))
		return
	}

	gpBytes, _ := json.Marshal(sim.GeneratedPlan)
	var gp struct {
		Schedule           []models.ScheduleActivity `json:"schedule"`
		BudgetCategories   []models.BudgetCategoryItem `json:"budgetCategories"`
		VerificationStatus string                    `json:"verificationStatus"`
		AuditSummary       string                    `json:"auditSummary"`
	}
	_ = json.Unmarshal(gpBytes, &gp)

	mc := sim.ModifiedConstraints
	newDate, err := utils.ParseEventDate(mc.Date)
	if err != nil {
		newDate = event.Date
	}
	verStatus := "requires_manual_review"
	if gp.VerificationStatus == "verified" {
		verStatus = "verified"
	}
	now := time.Now().UTC()
	setEvent := bson.M{
		"guestCount":          mc.GuestCount,
		"budget":              mc.Budget,
		"date":                newDate,
		"durationHours":       mc.DurationHours,
		"location":            mc.Location,
		"isOutdoor":           mc.IsOutdoor,
		"verificationStatus":  verStatus,
		"verificationSummary": fmt.Sprintf("Applied approved simulation %q. %s", sim.Name, gp.AuditSummary),
		"updatedAt":           now,
	}
	if mc.CateringNotes != "" {
		setEvent["requirements.catering"] = mc.CateringNotes
	}

	var updatedEvent models.Event
	err = h.db.Col(database.CollEvents).FindOneAndUpdate(
		ctx,
		bson.M{"_id": event.ID},
		bson.M{"$set": setEvent},
		options.FindOneAndUpdate().SetReturnDocument(options.After),
	).Decode(&updatedEvent)
	if err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}

	var budget models.Budget
	if h.db.Col(database.CollBudgets).FindOne(ctx, bson.M{"eventId": event.ID}).Decode(&budget) == nil && len(gp.BudgetCategories) > 0 {
		budget.TotalBudget = mc.Budget
		for _, cItem := range gp.BudgetCategories {
			for i := range budget.Categories {
				if budget.Categories[i].Category == cItem.Category {
					budget.Categories[i].Allocated = cItem.Allocated
					budget.Categories[i].Estimated = cItem.Estimated
					if cItem.Notes != "" {
						budget.Categories[i].Notes = cItem.Notes
					}
					break
				}
			}
		}
		var alloc, est, res float64
		for _, cat := range budget.Categories {
			alloc += cat.Allocated
			est += cat.Estimated
			if cat.Category == "Emergency reserve" {
				res = cat.Allocated
			}
		}
		budget.AllocatedBudget = utils.Round2(alloc)
		budget.EstimatedExpenses = utils.Round2(est)
		budget.EmergencyReserve = res
		budget.UpdatedAt = now
		_, _ = h.db.Col(database.CollBudgets).ReplaceOne(ctx, bson.M{"eventId": event.ID}, budget)
	}

	if len(gp.Schedule) > 0 {
		conflicts := utils.ValidateSchedule(gp.Schedule, updatedEvent.StartTime, updatedEvent.EndTime)
		_, _ = h.db.Col(database.CollSchedules).UpdateOne(
			ctx,
			bson.M{"eventId": event.ID},
			bson.M{"$set": bson.M{
				"activities":      gp.Schedule,
				"conflicts":       conflicts,
				"isValid":         len(conflicts) == 0,
				"lastValidatedAt": now,
				"updatedAt":       now,
			}},
			options.Update().SetUpsert(true),
		)
	}

	sim.Status = "approved"
	sim.UpdatedAt = now
	_, _ = h.db.Col(database.CollSimulations).UpdateOne(ctx, bson.M{"_id": sim.ID}, bson.M{"$set": bson.M{"status": "approved", "updatedAt": now}})

	if h.sock != nil {
		h.sock.EmitEventUpdate(event.ID.Hex(), "plan:updated", map[string]any{"appliedSimulationId": sim.ID.Hex()})
	}
	services.LogActivity(ctx, h.db, &event.ID, user.ID, user.Name, "SIMULATION_APPLIED",
		fmt.Sprintf("Approved and applied simulation %q to event.", sim.Name))

	c.JSON(http.StatusOK, gin.H{"event": updatedEvent, "simulation": sim})
}

// ===== REPORTS & ACTIVITY =====

func (h *WorkspaceHandler) GetReports(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	tasks := make([]models.Task, 0)
	if cur, err := h.db.Col(database.CollTasks).Find(ctx, bson.M{"eventId": event.ID}); err == nil {
		_ = cur.All(ctx, &tasks)
	}
	var schedule *models.Schedule
	var schDoc models.Schedule
	if h.db.Col(database.CollSchedules).FindOne(ctx, bson.M{"eventId": event.ID}).Decode(&schDoc) == nil {
		schedule = &schDoc
	}
	var budget *models.Budget
	var budDoc models.Budget
	if h.db.Col(database.CollBudgets).FindOne(ctx, bson.M{"eventId": event.ID}).Decode(&budDoc) == nil {
		budget = &budDoc
	}
	risks := make([]models.Risk, 0)
	if cur, err := h.db.Col(database.CollRisks).Find(ctx, bson.M{"eventId": event.ID}); err == nil {
		_ = cur.All(ctx, &risks)
	}
	vendors := make([]models.Vendor, 0)
	if cur, err := h.db.Col(database.CollVendors).Find(ctx, bson.M{"eventId": event.ID}); err == nil {
		_ = cur.All(ctx, &vendors)
	}
	guests := make([]models.Guest, 0)
	if cur, err := h.db.Col(database.CollGuests).Find(ctx, bson.M{"eventId": event.ID}); err == nil {
		_ = cur.All(ctx, &guests)
	}
	execs := make([]models.AgentExecution, 0)
	if cur, err := h.db.Col(database.CollAgentExecutions).Find(ctx, bson.M{"eventId": event.ID}, options.Find().SetSort(bson.D{{Key: "createdAt", Value: -1}})); err == nil {
		_ = cur.All(ctx, &execs)
	}

	confirmed, checkedIn := 0, 0
	for _, g := range guests {
		if g.RsvpStatus == "confirmed" {
			confirmed++
		}
		if g.CheckInStatus == "checked_in" {
			checkedIn++
		}
	}
	maxCycle := 0
	for _, ex := range execs {
		if ex.CycleNumber > maxCycle {
			maxCycle = ex.CycleNumber
		}
	}

	var weather any
	if event.IsOutdoor {
		weather = services.GetWeatherForecast(ctx, nil, event.Location, event.Date.UTC().Format(time.RFC3339))
	}

	c.JSON(http.StatusOK, gin.H{
		"generatedAt": time.Now().UTC().Format(time.RFC3339),
		"event":       event,
		"tasks":       tasks,
		"schedule":    schedule,
		"budget":      budget,
		"risks":       risks,
		"vendors":     vendors,
		"guestSummary": gin.H{
			"totalInvited": len(guests),
			"confirmed":    confirmed,
			"checkedIn":    checkedIn,
		},
		"agentSummary": gin.H{
			"totalExecutions": len(execs),
			"cycles":          maxCycle,
			"executions":      execs,
		},
		"weather": weather,
	})
}

func (h *WorkspaceHandler) GenerateReport(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	user, _ := middleware.GetAuthUser(c)
	services.LogActivity(c.Request.Context(), h.db, &event.ID, user.ID, user.Name, "REPORT_GENERATED",
		"Generated comprehensive event verification report.")
	c.JSON(http.StatusOK, gin.H{
		"generatedAt": time.Now().UTC().Format(time.RFC3339),
		"eventId":     event.ID.Hex(),
	})
}

func (h *WorkspaceHandler) PostEvent(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	user, _ := middleware.GetAuthUser(c)

	var body struct {
		ActualAttendance       int     `json:"actualAttendance"`
		ActualExpenses         float64 `json:"actualExpenses"`
		CompletedTasksCount    int     `json:"completedTasksCount"`
		DelaysNotes            string  `json:"delaysNotes"`
		VendorPerformanceNotes string  `json:"vendorPerformanceNotes"`
		GuestFeedbackSummary   string  `json:"guestFeedbackSummary"`
		IncidentsNotes         string  `json:"incidentsNotes"`
		OverallRating          float64 `json:"overallRating"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || body.ActualAttendance < 0 || body.ActualExpenses < 0 || body.OverallRating < 1 || body.OverallRating > 5 {
		utils.BadRequest(c, "Validation failed")
		return
	}

	recs := []string{}
	if body.ActualExpenses > event.Budget {
		recs = append(recs, fmt.Sprintf("Actual expenses (%.2f) exceeded planned budget (%.2f) by %.2f. Increase contingency reserve for similar events.",
			body.ActualExpenses, event.Budget, body.ActualExpenses-event.Budget))
	} else {
		recs = append(recs, "Budget discipline held within target allocation.")
	}
	if float64(body.ActualAttendance) < float64(event.GuestCount)*0.75 {
		recs = append(recs, fmt.Sprintf("Actual attendance (%d) was significantly below estimated (%d). Consider tiered RSVP reminders.",
			body.ActualAttendance, event.GuestCount))
	} else if body.ActualAttendance > event.GuestCount {
		recs = append(recs, fmt.Sprintf("Attendance exceeded forecast by %d; buffer catering and seating by 10-15%%.",
			body.ActualAttendance-event.GuestCount))
	}
	if strings.TrimSpace(body.DelaysNotes) != "" {
		recs = append(recs, "Add 15-30 minute transition buffers between critical stage/vendor handoffs.")
	}

	now := time.Now().UTC()
	report := &models.PostEventReport{
		ActualAttendance:       body.ActualAttendance,
		ActualExpenses:         body.ActualExpenses,
		CompletedTasksCount:    body.CompletedTasksCount,
		DelaysNotes:            body.DelaysNotes,
		VendorPerformanceNotes: body.VendorPerformanceNotes,
		GuestFeedbackSummary:   body.GuestFeedbackSummary,
		IncidentsNotes:         body.IncidentsNotes,
		OverallRating:          body.OverallRating,
		Recommendations:        recs,
		SubmittedAt:            now,
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var budget models.Budget
	_ = h.db.Col(database.CollBudgets).FindOne(ctx, bson.M{"eventId": event.ID}).Decode(&budget)

	var updated models.Event
	err := h.db.Col(database.CollEvents).FindOneAndUpdate(
		ctx,
		bson.M{"_id": event.ID},
		bson.M{"$set": bson.M{"status": "completed", "postEventReport": report, "updatedAt": now}},
		options.FindOneAndUpdate().SetReturnDocument(options.After),
	).Decode(&updated)
	if err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}

	services.LogActivity(ctx, h.db, &event.ID, user.ID, user.Name, "POST_EVENT_ANALYTICS_SAVED",
		fmt.Sprintf("Submitted post-event report (Rating: %.1f/5, Attendance: %d).", body.OverallRating, body.ActualAttendance))

	c.JSON(http.StatusOK, gin.H{
		"event": updated,
		"comparison": gin.H{
			"plannedBudget":    event.Budget,
			"actualExpenses":   body.ActualExpenses,
			"allocatedBudget":  budget.AllocatedBudget,
			"estimatedGuests":  event.GuestCount,
			"actualAttendance": body.ActualAttendance,
		},
	})
}

func (h *WorkspaceHandler) GetEventActivity(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	cur, err := h.db.Col(database.CollActivityLogs).Find(
		ctx,
		bson.M{"eventId": event.ID},
		options.Find().SetSort(bson.D{{Key: "timestamp", Value: -1}}).SetLimit(50),
	)
	if err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	logs := make([]models.ActivityLog, 0)
	_ = cur.All(ctx, &logs)
	c.JSON(http.StatusOK, gin.H{"activity": logs})
}
