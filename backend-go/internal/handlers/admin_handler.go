package handlers

import (
	"context"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"

	"threeshots-backend/internal/config"
	"threeshots-backend/internal/database"
	"threeshots-backend/internal/middleware"
	"threeshots-backend/internal/models"
	"threeshots-backend/internal/services"
	"threeshots-backend/internal/utils"
)

type AdminHandler struct {
	cfg *config.Config
	db  *database.DB
}

func NewAdminHandler(cfg *config.Config, db *database.DB) *AdminHandler {
	return &AdminHandler{cfg: cfg, db: db}
}

func (h *AdminHandler) Overview(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	totalUsers, _ := h.db.Col(database.CollUsers).CountDocuments(ctx, bson.M{})
	totalEvents, _ := h.db.Col(database.CollEvents).CountDocuments(ctx, bson.M{})
	activeExecs, _ := h.db.Col(database.CollAgentExecutions).CountDocuments(ctx, bson.M{
		"status": bson.M{"$in": []string{"thinking", "executing", "reviewing"}},
	})
	completedExecs, _ := h.db.Col(database.CollAgentExecutions).CountDocuments(ctx, bson.M{"status": "completed"})
	failedExecs, _ := h.db.Col(database.CollAgentExecutions).CountDocuments(ctx, bson.M{"status": "failed"})

	agentBreakdown := make([]bson.M, 0)
	pipe := mongo.Pipeline{
		{{Key: "$group", Value: bson.D{
			{Key: "_id", Value: "$agentType"},
			{Key: "totalRuns", Value: bson.D{{Key: "$sum", Value: 1}}},
			{Key: "avgDurationMs", Value: bson.D{{Key: "$avg", Value: "$durationMs"}}},
			{Key: "failedCount", Value: bson.D{{Key: "$sum", Value: bson.D{{Key: "$cond", Value: bson.A{bson.D{{Key: "$eq", Value: bson.A{"$status", "failed"}}}, 1, 0}}}}}},
		}}},
	}
	if cur, err := h.db.Col(database.CollAgentExecutions).Aggregate(ctx, pipe); err == nil {
		_ = cur.All(ctx, &agentBreakdown)
	}

	eventsByStatus := make([]bson.M, 0)
	evPipe := mongo.Pipeline{
		{{Key: "$group", Value: bson.D{
			{Key: "_id", Value: "$verificationStatus"},
			{Key: "count", Value: bson.D{{Key: "$sum", Value: 1}}},
		}}},
	}
	if cur, err := h.db.Col(database.CollEvents).Aggregate(ctx, evPipe); err == nil {
		_ = cur.All(ctx, &eventsByStatus)
	}

	recentActivity := make([]models.ActivityLog, 0)
	if cur, err := h.db.Col(database.CollActivityLogs).Find(
		ctx,
		bson.M{},
		options.Find().SetSort(bson.D{{Key: "timestamp", Value: -1}}).SetLimit(30),
	); err == nil {
		_ = cur.All(ctx, &recentActivity)
	}

	rawUsers := make([]models.User, 0)
	if cur, err := h.db.Col(database.CollUsers).Find(
		ctx,
		bson.M{},
		options.Find().SetSort(bson.D{{Key: "createdAt", Value: -1}}),
	); err == nil {
		_ = cur.All(ctx, &rawUsers)
	}

	users := make([]gin.H, 0, len(rawUsers))
	for _, u := range rawUsers {
		users = append(users, gin.H{
			"id":        u.ID.Hex(),
			"name":      u.Name,
			"email":     u.Email,
			"role":      u.Role,
			"isDemo":    u.IsDemo,
			"createdAt": u.CreatedAt,
		})
	}

	c.JSON(http.StatusOK, gin.H{
		"stats": gin.H{
			"totalUsers":          totalUsers,
			"totalEvents":         totalEvents,
			"activeExecutions":    activeExecs,
			"completedExecutions": completedExecs,
			"failedExecutions":    failedExecs,
		},
		"agentBreakdown": agentBreakdown,
		"eventsByStatus": eventsByStatus,
		"recentActivity": recentActivity,
		"users":          users,
	})
}

func (h *AdminHandler) UpdateUserRole(c *gin.Context) {
	targetID := c.Param("userId")
	oid, err := primitive.ObjectIDFromHex(targetID)
	if err != nil {
		utils.BadRequest(c, "Invalid userId format")
		return
	}

	var body struct {
		Role string `json:"role"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || (body.Role != "admin" && body.Role != "organizer") {
		utils.BadRequest(c, "Validation failed", gin.H{"role": []string{"Role must be admin or organizer"}})
		return
	}

	adminUser, _ := middleware.GetAuthUser(c)
	if targetID == adminUser.ID {
		utils.BadRequest(c, "Cannot change your own role")
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var updated models.User
	opts := options.FindOneAndUpdate().SetReturnDocument(options.After)
	err = h.db.Col(database.CollUsers).FindOneAndUpdate(
		ctx,
		bson.M{"_id": oid},
		bson.M{"$set": bson.M{"role": body.Role, "updatedAt": time.Now().UTC()}},
		opts,
	).Decode(&updated)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			utils.NotFound(c, "User not found")
			return
		}
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}

	services.LogActivity(ctx, h.db, nil, adminUser.ID, adminUser.Name, "USER_ROLE_UPDATED", "Updated role for "+updated.Email+" to "+body.Role+".")
	c.JSON(http.StatusOK, gin.H{"user": updated.ToDTO()})
}
