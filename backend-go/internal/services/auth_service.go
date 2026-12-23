package services

import (
	"context"
	"errors"
	"strings"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"

	"threeshots-backend/internal/auth"
	"threeshots-backend/internal/config"
	"threeshots-backend/internal/database"
	"threeshots-backend/internal/models"
)

type ServiceError struct {
	Status  int
	Message string
}

func (e *ServiceError) Error() string { return e.Message }

type AuthResult struct {
	Token string             `json:"token"`
	User  models.AuthUserDTO `json:"user"`
}

func RegisterOrganizer(ctx context.Context, cfg *config.Config, db *database.DB, name, email, password string) (*AuthResult, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	name = strings.TrimSpace(name)

	var existing models.User
	err := db.Col(database.CollUsers).FindOne(ctx, bson.M{"email": email}).Decode(&existing)
	if err == nil {
		return nil, &ServiceError{Status: 409, Message: "An account with this email already exists"}
	}
	if !errors.Is(err, mongo.ErrNoDocuments) {
		return nil, err
	}

	hash, err := auth.HashPassword(password)
	if err != nil {
		return nil, err
	}

	now := time.Now().UTC()
	user := models.User{
		ID:        primitive.NewObjectID(),
		Name:      name,
		Email:     email,
		Password:  hash,
		Role:      "organizer",
		IsDemo:    false,
		CreatedAt: now,
		UpdatedAt: now,
	}
	if _, err := db.Col(database.CollUsers).InsertOne(ctx, user); err != nil {
		if mongo.IsDuplicateKeyError(err) {
			return nil, &ServiceError{Status: 409, Message: "An account with this email already exists"}
		}
		return nil, err
	}

	token, err := auth.SignToken(user.ID.Hex(), user.Role, user.Email, cfg.JWTSecret)
	if err != nil {
		return nil, err
	}

	LogActivity(ctx, db, nil, user.ID.Hex(), user.Name, "USER_REGISTERED", "Registered organizer account ("+user.Email+").")
	return &AuthResult{Token: token, User: user.ToDTO()}, nil
}

func AuthenticateWithCredentials(ctx context.Context, cfg *config.Config, db *database.DB, email, password string) (*AuthResult, error) {
	email = strings.ToLower(strings.TrimSpace(email))

	var user models.User
	err := db.Col(database.CollUsers).FindOne(ctx, bson.M{"email": email}).Decode(&user)
	if err != nil || !auth.CheckPassword(password, user.Password) {
		return nil, &ServiceError{Status: 401, Message: "Invalid email or password"}
	}

	token, err := auth.SignToken(user.ID.Hex(), user.Role, user.Email, cfg.JWTSecret)
	if err != nil {
		return nil, err
	}

	details := user.Role + " signed in."
	if user.IsDemo {
		details = user.Role + " signed in (Demo Account)."
	}
	LogActivity(ctx, db, nil, user.ID.Hex(), user.Name, "USER_LOGIN", details)
	return &AuthResult{Token: token, User: user.ToDTO()}, nil
}

func AuthenticateDemoRole(ctx context.Context, cfg *config.Config, db *database.DB, role string) (*AuthResult, error) {
	if !cfg.EnableDemoLogin {
		return nil, &ServiceError{Status: 403, Message: "Demo quick login is disabled in this environment"}
	}

	email := "organizer@threeshots.demo"
	password := cfg.DemoOrganizerPassword
	if role == "admin" {
		email = "admin@threeshots.demo"
		password = cfg.DemoAdminPassword
	}

	var user models.User
	err := db.Col(database.CollUsers).FindOne(ctx, bson.M{"email": email, "isDemo": true}).Decode(&user)
	if err != nil {
		return nil, &ServiceError{Status: 404, Message: "Demo account not seeded. Run the Go seed command on the backend."}
	}

	if !auth.CheckPassword(password, user.Password) {
		return nil, &ServiceError{Status: 401, Message: "Demo account credentials mismatch"}
	}

	token, err := auth.SignToken(user.ID.Hex(), user.Role, user.Email, cfg.JWTSecret)
	if err != nil {
		return nil, err
	}

	LogActivity(ctx, db, nil, user.ID.Hex(), user.Name, "USER_LOGIN", user.Role+" signed in (Demo Quick Login).")
	return &AuthResult{Token: token, User: user.ToDTO()}, nil
}

func RevokeToken(ctx context.Context, db *database.DB, jti string, exp int64) error {
	if jti == "" {
		return nil
	}
	expiresAt := time.Now().UTC().Add(24 * time.Hour)
	if exp > 0 {
		expiresAt = time.Unix(exp, 0).UTC()
	}
	opts := options.Update().SetUpsert(true)
	_, err := db.Col(database.CollRevokedTokens).UpdateOne(
		ctx,
		bson.M{"jti": jti},
		bson.M{"$setOnInsert": bson.M{"jti": jti, "expiresAt": expiresAt}},
		opts,
	)
	return err
}
