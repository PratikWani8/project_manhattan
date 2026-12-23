package services

import (
	"context"
	"time"

	"go.mongodb.org/mongo-driver/bson/primitive"

	"threeshots-backend/internal/database"
	"threeshots-backend/internal/models"
)

func LogActivity(ctx context.Context, db *database.DB, eventID *primitive.ObjectID, userID string, actor, action, details string) {
	uid, err := primitive.ObjectIDFromHex(userID)
	if err != nil {
		return
	}
	logCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	_, _ = db.Col(database.CollActivityLogs).InsertOne(logCtx, models.ActivityLog{
		ID:        primitive.NewObjectID(),
		EventID:   eventID,
		UserID:    uid,
		Actor:     actor,
		Action:    action,
		Details:   details,
		Timestamp: time.Now().UTC(),
	})
}
