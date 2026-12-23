package handlers

import (
	"context"
	"math"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo/options"

	"threeshots-backend/internal/config"
	"threeshots-backend/internal/database"
	"threeshots-backend/internal/middleware"
	"threeshots-backend/internal/models"
	"threeshots-backend/internal/utils"
)

type DashboardHandler struct {
	cfg *config.Config
	db  *database.DB
}

func NewDashboardHandler(cfg *config.Config, db *database.DB) *DashboardHandler {
	return &DashboardHandler{cfg: cfg, db: db}
}

func (h *DashboardHandler) Overview(c *gin.Context) {
	user, _ := middleware.GetAuthUser(c)
	uid, err := primitive.ObjectIDFromHex(user.ID)
	if err != nil {
		utils.Unauthorized(c, "Authentication required")
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	now := time.Now().UTC()
	cur, err := h.db.Col(database.CollEvents).Find(
		ctx,
		bson.M{"ownerId": uid},
		options.Find().SetSort(bson.D{{Key: "date", Value: 1}}),
	)
	if err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	var events []models.Event
	if err := cur.All(ctx, &events); err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	if events == nil {
		events = []models.Event{}
	}

	eventIDs := make([]primitive.ObjectID, 0, len(events))
	var completedEvents, upcomingEvents int
	var totalBudgetPool float64
	for _, e := range events {
		eventIDs = append(eventIDs, e.ID)
		if e.Status == "completed" {
			completedEvents++
		} else if !e.Date.Before(now) {
			upcomingEvents++
		}
		totalBudgetPool += e.Budget
	}

	var pendingTasksCount int64
	var totalAllocated, totalActualExpenses float64
	recentExecs := make([]models.AgentExecution, 0)
	upcomingDeadlines := make([]models.Task, 0)

	if len(eventIDs) > 0 {
		pendingTasksCount, _ = h.db.Col(database.CollTasks).CountDocuments(ctx, bson.M{
			"eventId": bson.M{"$in": eventIDs},
			"status":  bson.M{"$in": []string{"pending", "in_progress"}},
		})

		bCur, err := h.db.Col(database.CollBudgets).Find(ctx, bson.M{"eventId": bson.M{"$in": eventIDs}})
		if err == nil {
			var budgets []models.Budget
			if bCur.All(ctx, &budgets) == nil {
				for _, b := range budgets {
					totalAllocated += b.AllocatedBudget
					totalActualExpenses += b.ActualExpenses
				}
			}
		}

		eCur, err := h.db.Col(database.CollAgentExecutions).Find(
			ctx,
			bson.M{"eventId": bson.M{"$in": eventIDs}},
			options.Find().SetSort(bson.D{{Key: "createdAt", Value: -1}}).SetLimit(10),
		)
		if err == nil {
			_ = eCur.All(ctx, &recentExecs)
		}

		tCur, err := h.db.Col(database.CollTasks).Find(
			ctx,
			bson.M{
				"eventId":  bson.M{"$in": eventIDs},
				"status":   bson.M{"$ne": "completed"},
				"deadline": bson.M{"$ne": nil},
			},
			options.Find().SetSort(bson.D{{Key: "deadline", Value: 1}}).SetLimit(6),
		)
		if err == nil {
			_ = tCur.All(ctx, &upcomingDeadlines)
		}
	}

	activeCount := 0
	for _, ex := range recentExecs {
		if ex.Status == "thinking" || ex.Status == "executing" || ex.Status == "reviewing" {
			activeCount++
		}
	}

	utilPct := 0
	if totalBudgetPool > 0 {
		utilPct = int(math.Round((totalAllocated / totalBudgetPool) * 100))
	}

	recentEvents := events
	if len(recentEvents) > 8 {
		recentEvents = recentEvents[:8]
	}

	c.JSON(http.StatusOK, gin.H{
		"stats": gin.H{
			"totalEvents":              len(events),
			"upcomingEvents":           upcomingEvents,
			"completedEvents":          completedEvents,
			"pendingTasks":             pendingTasksCount,
			"totalBudgetPool":          totalBudgetPool,
			"totalAllocated":           totalAllocated,
			"totalActualExpenses":      totalActualExpenses,
			"budgetUtilizationPercent": utilPct,
		},
		"agentSystemStatus": gin.H{
			"activeCount":      activeCount,
			"recentExecutions": recentExecs,
		},
		"upcomingDeadlines": upcomingDeadlines,
		"recentEvents":      recentEvents,
	})
}

func (h *DashboardHandler) Activity(c *gin.Context) {
	user, _ := middleware.GetAuthUser(c)
	uid, _ := primitive.ObjectIDFromHex(user.ID)

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	cur, err := h.db.Col(database.CollActivityLogs).Find(
		ctx,
		bson.M{"userId": uid},
		options.Find().SetSort(bson.D{{Key: "timestamp", Value: -1}}).SetLimit(25),
	)
	if err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	logs := make([]models.ActivityLog, 0)
	_ = cur.All(ctx, &logs)
	c.JSON(http.StatusOK, gin.H{"activity": logs})
}
