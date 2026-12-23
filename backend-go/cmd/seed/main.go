package main

import (
	"context"
	"log"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo/options"

	"threeshots-backend/internal/auth"
	"threeshots-backend/internal/config"
	"threeshots-backend/internal/database"
	"threeshots-backend/internal/models"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("Invalid config: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	db, err := database.Connect(ctx, cfg.MongoURI)
	if err != nil {
		log.Fatalf("MongoDB connect failed: %v", err)
	}
	defer func() { _ = db.Disconnect(context.Background()) }()

	adminHash, err := auth.HashPassword(cfg.DemoAdminPassword)
	if err != nil {
		log.Fatalf("Failed hashing admin password: %v", err)
	}
	orgHash, err := auth.HashPassword(cfg.DemoOrganizerPassword)
	if err != nil {
		log.Fatalf("Failed hashing organizer password: %v", err)
	}

	now := time.Now().UTC()
	var adminUser models.User
	err = db.Col(database.CollUsers).FindOneAndUpdate(
		ctx,
		bson.M{"email": "admin@threeshots.demo"},
		bson.M{
			"$set": bson.M{
				"name":      "Demo Platform Admin",
				"email":     "admin@threeshots.demo",
				"password":  adminHash,
				"role":      "admin",
				"isDemo":    true,
				"updatedAt": now,
			},
			"$setOnInsert": bson.M{"_id": primitive.NewObjectID(), "createdAt": now},
		},
		options.FindOneAndUpdate().SetUpsert(true).SetReturnDocument(options.After),
	).Decode(&adminUser)
	if err != nil {
		log.Fatalf("Failed seeding admin user: %v", err)
	}

	var orgUser models.User
	err = db.Col(database.CollUsers).FindOneAndUpdate(
		ctx,
		bson.M{"email": "organizer@threeshots.demo"},
		bson.M{
			"$set": bson.M{
				"name":      "Demo Event Organizer",
				"email":     "organizer@threeshots.demo",
				"password":  orgHash,
				"role":      "organizer",
				"isDemo":    true,
				"updatedAt": now,
			},
			"$setOnInsert": bson.M{"_id": primitive.NewObjectID(), "createdAt": now},
		},
		options.FindOneAndUpdate().SetUpsert(true).SetReturnDocument(options.After),
	).Decode(&orgUser)
	if err != nil {
		log.Fatalf("Failed seeding organizer user: %v", err)
	}

	log.Printf("Seeded Demo Accounts:")
	log.Printf("  Admin:     %s", adminUser.Email)
	log.Printf("  Organizer: %s", orgUser.Email)
}
