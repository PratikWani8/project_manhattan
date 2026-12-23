package handlers

import (
	"context"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo/options"

	"threeshots-backend/internal/config"
	"threeshots-backend/internal/database"
	"threeshots-backend/internal/middleware"
	"threeshots-backend/internal/models"
	"threeshots-backend/internal/services"
	"threeshots-backend/internal/utils"
)

type EventHandler struct {
	cfg *config.Config
	db  *database.DB
}

func NewEventHandler(cfg *config.Config, db *database.DB) *EventHandler {
	return &EventHandler{cfg: cfg, db: db}
}

func (h *EventHandler) Create(c *gin.Context) {
	var body struct {
		Name          string                    `json:"name"`
		Category      string                    `json:"category"`
		Description   string                    `json:"description"`
		Date          string                    `json:"date"`
		DurationHours *float64                  `json:"durationHours"`
		StartTime     string                    `json:"startTime"`
		EndTime       string                    `json:"endTime"`
		Location      string                    `json:"location"`
		IsOutdoor     bool                      `json:"isOutdoor"`
		GuestCount    int                       `json:"guestCount"`
		Budget        float64                   `json:"budget"`
		Currency      string                    `json:"currency"`
		Style         string                    `json:"style"`
		Requirements  *models.EventRequirements `json:"requirements"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		utils.BadRequest(c, "Validation failed")
		return
	}

	body.Name = strings.TrimSpace(body.Name)
	body.Description = strings.TrimSpace(body.Description)
	body.Location = strings.TrimSpace(body.Location)
	if len(body.Name) < 2 || len(body.Name) > 180 {
		utils.BadRequest(c, "Validation failed", gin.H{"name": []string{"Name must be 2-180 characters"}})
		return
	}
	if !utils.Contains(models.EventCategories, body.Category) {
		utils.BadRequest(c, "Validation failed", gin.H{"category": []string{"Invalid event category"}})
		return
	}
	if len(body.Description) < 10 || len(body.Description) > 4000 {
		utils.BadRequest(c, "Validation failed", gin.H{"description": []string{"Description must be 10-4000 characters"}})
		return
	}
	evDate, err := utils.ParseEventDate(body.Date)
	if err != nil {
		utils.BadRequest(c, "Validation failed", gin.H{"date": []string{"Invalid event date"}})
		return
	}
	if !utils.HHMMRegex.MatchString(body.StartTime) || !utils.HHMMRegex.MatchString(body.EndTime) {
		utils.BadRequest(c, "Validation failed", gin.H{"startTime": []string{"Use HH:mm format"}})
		return
	}
	if !utils.IsEndAfterStart(body.StartTime, body.EndTime) {
		utils.BadRequest(c, "End time must be after start time", gin.H{"endTime": []string{"End time must be after start time"}})
		return
	}
	if len(body.Location) < 2 || len(body.Location) > 300 {
		utils.BadRequest(c, "Validation failed", gin.H{"location": []string{"Location must be 2-300 characters"}})
		return
	}
	if body.GuestCount < 1 || body.GuestCount > 1000000 {
		utils.BadRequest(c, "Validation failed", gin.H{"guestCount": []string{"Guest count must be >= 1"}})
		return
	}
	if body.Budget < 0 {
		utils.BadRequest(c, "Validation failed", gin.H{"budget": []string{"Budget must be non-negative"}})
		return
	}
	dur := 6.0
	if body.DurationHours != nil {
		dur = *body.DurationHours
	}
	if dur < 0.5 || dur > 168 {
		utils.BadRequest(c, "Validation failed", gin.H{"durationHours": []string{"Duration must be between 0.5 and 168 hours"}})
		return
	}
	currency := strings.ToUpper(strings.TrimSpace(body.Currency))
	if currency == "" {
		currency = "INR"
	}
	reqs := models.EventRequirements{
		Activities:              []string{},
		Equipment:               []string{},
		BudgetPriorities:        []string{},
		EmergencyReservePercent: 10,
	}
	if body.Requirements != nil {
		reqs = *body.Requirements
		if reqs.Activities == nil {
			reqs.Activities = []string{}
		}
		if reqs.Equipment == nil {
			reqs.Equipment = []string{}
		}
		if reqs.BudgetPriorities == nil {
			reqs.BudgetPriorities = []string{}
		}
		if reqs.EmergencyReservePercent < 0 || reqs.EmergencyReservePercent > 50 {
			utils.BadRequest(c, "Validation failed", gin.H{"emergencyReservePercent": []string{"Must be between 0 and 50"}})
			return
		}
	}

	user, _ := middleware.GetAuthUser(c)
	ownerOID, _ := primitive.ObjectIDFromHex(user.ID)
	now := time.Now().UTC()

	event := models.Event{
		ID:                 primitive.NewObjectID(),
		OwnerID:            ownerOID,
		Name:               body.Name,
		Category:           body.Category,
		Description:        body.Description,
		Date:               evDate,
		DurationHours:      dur,
		StartTime:          body.StartTime,
		EndTime:            body.EndTime,
		Location:           body.Location,
		IsOutdoor:          body.IsOutdoor,
		GuestCount:         body.GuestCount,
		Budget:             body.Budget,
		Currency:           currency,
		Style:              strings.TrimSpace(body.Style),
		Requirements:       reqs,
		Status:             "draft",
		VerificationStatus: "unverified",
		VenueLayout:        models.DefaultVenueLayout(),
		CreatedAt:          now,
		UpdatedAt:          now,
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	if _, err := h.db.Col(database.CollEvents).InsertOne(ctx, event); err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}

	// Initialize Budget (all 11 categories) & empty Schedule container
	initialReserve := math.Round(body.Budget * (reqs.EmergencyReservePercent / 100.0))
	cats := make([]models.BudgetCategoryItem, 0, len(models.BudgetCategories))
	for _, cat := range models.BudgetCategories {
		alloc := 0.0
		if cat == "Emergency reserve" {
			alloc = initialReserve
		}
		cats = append(cats, models.BudgetCategoryItem{
			Category:    cat,
			Allocated:   alloc,
			Estimated:   0,
			Actual:      0,
			PriceSource: "user_provided",
			Flexible:    cat != "Venue" && cat != "Emergency reserve",
			Notes:       "",
		})
	}
	_, _ = h.db.Col(database.CollBudgets).InsertOne(ctx, models.Budget{
		ID:                primitive.NewObjectID(),
		EventID:           event.ID,
		Currency:          currency,
		TotalBudget:       body.Budget,
		AllocatedBudget:   initialReserve,
		EstimatedExpenses: 0,
		ActualExpenses:    0,
		EmergencyReserve:  initialReserve,
		Categories:        cats,
		Expenses:          []models.ExpenseItem{},
		CostOptimizations: []string{},
		CreatedAt:         now,
		UpdatedAt:         now,
	})

	_, _ = h.db.Col(database.CollSchedules).InsertOne(ctx, models.Schedule{
		ID:                 primitive.NewObjectID(),
		EventID:            event.ID,
		Activities:         []models.ScheduleActivity{},
		Conflicts:          []models.ScheduleConflict{},
		ExecutionChecklist: []models.ChecklistItem{},
		IsValid:            true,
		LastValidatedAt:    now,
		CreatedAt:          now,
		UpdatedAt:          now,
	})

	services.LogActivity(ctx, h.db, &event.ID, user.ID, user.Name, "EVENT_CREATED",
		"Created event \""+event.Name+"\" ("+event.Category+").")

	c.JSON(http.StatusCreated, gin.H{"event": event})
}

func (h *EventHandler) List(c *gin.Context) {
	user, _ := middleware.GetAuthUser(c)
	ownerOID, _ := primitive.ObjectIDFromHex(user.ID)

	page := 1
	if p := c.Query("page"); p != "" {
		n, err := strconv.Atoi(p)
		if err != nil || n < 1 {
			utils.BadRequest(c, "Invalid page query parameter")
			return
		}
		page = n
	}
	limit := 20
	if l := c.Query("limit"); l != "" {
		n, err := strconv.Atoi(l)
		if err != nil || n < 1 || n > 50 {
			utils.BadRequest(c, "Invalid limit query parameter")
			return
		}
		limit = n
	}

	filter := bson.M{"ownerId": ownerOID}
	if st := c.Query("status"); st != "" {
		validStatuses := []string{"draft", "planning", "planned", "active", "completed"}
		if !utils.Contains(validStatuses, st) {
			utils.BadRequest(c, "Invalid status filter")
			return
		}
		filter["status"] = st
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	total, err := h.db.Col(database.CollEvents).CountDocuments(ctx, filter)
	if err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}

	skip := int64((page - 1) * limit)
	cur, err := h.db.Col(database.CollEvents).Find(
		ctx,
		filter,
		options.Find().
			SetSort(bson.D{{Key: "date", Value: 1}, {Key: "createdAt", Value: -1}}).
			SetSkip(skip).
			SetLimit(int64(limit)),
	)
	if err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	events := make([]models.Event, 0)
	_ = cur.All(ctx, &events)

	totalPages := int(math.Ceil(float64(total) / float64(limit)))
	c.JSON(http.StatusOK, gin.H{
		"events": events,
		"pagination": gin.H{
			"page":       page,
			"limit":      limit,
			"total":      total,
			"totalPages": totalPages,
		},
	})
}

func (h *EventHandler) GetOne(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"event": middleware.GetEventDoc(c)})
}

func (h *EventHandler) Update(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	user, _ := middleware.GetAuthUser(c)

	var body struct {
		Name          *string                   `json:"name"`
		Category      *string                   `json:"category"`
		Description   *string                   `json:"description"`
		Date          *string                   `json:"date"`
		DurationHours *float64                  `json:"durationHours"`
		StartTime     *string                   `json:"startTime"`
		EndTime       *string                   `json:"endTime"`
		Location      *string                   `json:"location"`
		IsOutdoor     *bool                     `json:"isOutdoor"`
		GuestCount    *int                      `json:"guestCount"`
		Budget        *float64                  `json:"budget"`
		Currency      *string                   `json:"currency"`
		Style         *string                   `json:"style"`
		Status        *string                   `json:"status"`
		Requirements  *models.EventRequirements `json:"requirements"`
		VenueLayout   *models.VenueLayout       `json:"venueLayout"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		utils.BadRequest(c, "Validation failed")
		return
	}

	nextStart := event.StartTime
	if body.StartTime != nil {
		if !utils.HHMMRegex.MatchString(*body.StartTime) {
			utils.BadRequest(c, "Use HH:mm format for startTime")
			return
		}
		nextStart = *body.StartTime
	}
	nextEnd := event.EndTime
	if body.EndTime != nil {
		if !utils.HHMMRegex.MatchString(*body.EndTime) {
			utils.BadRequest(c, "Use HH:mm format for endTime")
			return
		}
		nextEnd = *body.EndTime
	}
	if !utils.IsEndAfterStart(nextStart, nextEnd) {
		utils.BadRequest(c, "End time must be after start time")
		return
	}

	coreChanged := false
	setDoc := bson.M{"updatedAt": time.Now().UTC()}

	if body.Name != nil {
		setDoc["name"] = strings.TrimSpace(*body.Name)
	}
	if body.Category != nil {
		if !utils.Contains(models.EventCategories, *body.Category) {
			utils.BadRequest(c, "Invalid event category")
			return
		}
		setDoc["category"] = *body.Category
	}
	if body.Description != nil {
		setDoc["description"] = strings.TrimSpace(*body.Description)
	}
	if body.Date != nil {
		d, err := utils.ParseEventDate(*body.Date)
		if err != nil {
			utils.BadRequest(c, "Invalid date format")
			return
		}
		if !d.Equal(event.Date) {
			coreChanged = true
		}
		setDoc["date"] = d
	}
	if body.DurationHours != nil {
		setDoc["durationHours"] = *body.DurationHours
	}
	if body.StartTime != nil {
		if *body.StartTime != event.StartTime {
			coreChanged = true
		}
		setDoc["startTime"] = *body.StartTime
	}
	if body.EndTime != nil {
		if *body.EndTime != event.EndTime {
			coreChanged = true
		}
		setDoc["endTime"] = *body.EndTime
	}
	if body.Location != nil {
		setDoc["location"] = strings.TrimSpace(*body.Location)
	}
	if body.IsOutdoor != nil {
		if *body.IsOutdoor != event.IsOutdoor {
			coreChanged = true
		}
		setDoc["isOutdoor"] = *body.IsOutdoor
	}
	if body.GuestCount != nil {
		if *body.GuestCount < 1 {
			utils.BadRequest(c, "Guest count must be >= 1")
			return
		}
		if *body.GuestCount != event.GuestCount {
			coreChanged = true
		}
		setDoc["guestCount"] = *body.GuestCount
	}
	if body.Budget != nil {
		if *body.Budget < 0 {
			utils.BadRequest(c, "Budget must be non-negative")
			return
		}
		if *body.Budget != event.Budget {
			coreChanged = true
		}
		setDoc["budget"] = *body.Budget
	}
	if body.Currency != nil {
		setDoc["currency"] = strings.ToUpper(strings.TrimSpace(*body.Currency))
	}
	if body.Style != nil {
		setDoc["style"] = strings.TrimSpace(*body.Style)
	}
	if body.Status != nil {
		validStatuses := []string{"draft", "planning", "planned", "active", "completed"}
		if !utils.Contains(validStatuses, *body.Status) {
			utils.BadRequest(c, "Invalid status")
			return
		}
		setDoc["status"] = *body.Status
	}
	if body.Requirements != nil {
		setDoc["requirements"] = *body.Requirements
	}
	if body.VenueLayout != nil {
		setDoc["venueLayout"] = *body.VenueLayout
	}

	if coreChanged && event.VerificationStatus == "verified" {
		setDoc["verificationStatus"] = "requires_manual_review"
		setDoc["verificationSummary"] = "Core event constraints changed after verification. Re-run AI planning or audit."
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	var updated models.Event
	err := h.db.Col(database.CollEvents).FindOneAndUpdate(
		ctx,
		bson.M{"_id": event.ID},
		bson.M{"$set": setDoc},
		options.FindOneAndUpdate().SetReturnDocument(options.After),
	).Decode(&updated)
	if err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}

	if body.Budget != nil {
		_, _ = h.db.Col(database.CollBudgets).UpdateOne(
			ctx,
			bson.M{"eventId": event.ID},
			bson.M{"$set": bson.M{"totalBudget": *body.Budget, "updatedAt": time.Now().UTC()}},
		)
	}

	services.LogActivity(ctx, h.db, &event.ID, user.ID, user.Name, "EVENT_UPDATED",
		"Updated settings for \""+updated.Name+"\".")

	c.JSON(http.StatusOK, gin.H{"event": updated})
}

func (h *EventHandler) Delete(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	user, _ := middleware.GetAuthUser(c)

	ctx, cancel := context.WithTimeout(c.Request.Context(), 15*time.Second)
	defer cancel()

	eventFilter := bson.M{"eventId": event.ID}
	colls := []string{
		database.CollTasks,
		database.CollSchedules,
		database.CollBudgets,
		database.CollRisks,
		database.CollVendors,
		database.CollGuests,
		database.CollSimulations,
		database.CollAgentExecutions,
		database.CollActivityLogs,
	}
	for _, coll := range colls {
		_, _ = h.db.Col(coll).DeleteMany(ctx, eventFilter)
	}
	_, _ = h.db.Col(database.CollEvents).DeleteOne(ctx, bson.M{"_id": event.ID})

	services.LogActivity(ctx, h.db, nil, user.ID, user.Name, "EVENT_DELETED",
		"Deleted event \""+event.Name+"\".")

	c.JSON(http.StatusOK, gin.H{"message": "Event deleted successfully"})
}

func (h *EventHandler) Weather(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	forecast := services.GetWeatherForecast(c.Request.Context(), nil, event.Location, event.Date.UTC().Format(time.RFC3339))
	c.JSON(http.StatusOK, gin.H{
		"isOutdoor": event.IsOutdoor,
		"forecast":  forecast,
	})
}
