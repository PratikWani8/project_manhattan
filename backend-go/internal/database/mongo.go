package database

import (
	"context"
	"fmt"
	"net/url"
	"reflect"
	"strings"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/bsontype"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

// Exact Mongoose default collection names for full compatibility with existing MongoDB data.
const (
	CollUsers           = "users"
	CollRevokedTokens   = "revokedtokens"
	CollEvents          = "events"
	CollAgentExecutions = "agentexecutions"
	CollTasks           = "tasks"
	CollSchedules       = "schedules"
	CollBudgets         = "budgets"
	CollGuests          = "guests"
	CollVendors         = "vendors"
	CollRisks           = "risks"
	CollSimulations     = "simulations"
	CollActivityLogs    = "activitylogs"
)

type DB struct {
	Client *mongo.Client
	Name   string
	Raw    *mongo.Database
}

func ExtractDBName(uri string) string {
	parsed, err := url.Parse(uri)
	if err == nil {
		name := strings.TrimPrefix(parsed.Path, "/")
		if name != "" {
			return name
		}
	}
	return "threeshots"
}

func Connect(ctx context.Context, uri string) (*DB, error) {
	connCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()

	// Ensure untyped BSON embedded documents (e.g. inside AgentExecution/Simulation) decode
	// into bson.M (map[string]any) instead of primitive.D so encoding/json outputs JSON objects.
	registry := bson.NewRegistryBuilder().
		RegisterTypeMapEntry(bsontype.EmbeddedDocument, reflect.TypeOf(bson.M{})).
		Build()

	client, err := mongo.Connect(connCtx, options.Client().ApplyURI(uri).SetRegistry(registry))
	if err != nil {
		return nil, fmt.Errorf("mongo connect failed: %w", err)
	}
	if err := client.Ping(connCtx, nil); err != nil {
		return nil, fmt.Errorf("mongo ping failed: %w", err)
	}

	dbName := ExtractDBName(uri)
	db := &DB{
		Client: client,
		Name:   dbName,
		Raw:    client.Database(dbName),
	}

	if err := db.EnsureIndexes(connCtx); err != nil {
		return nil, fmt.Errorf("ensure indexes failed: %w", err)
	}

	return db, nil
}

func (db *DB) Disconnect(ctx context.Context) error {
	return db.Client.Disconnect(ctx)
}

func (db *DB) Col(name string) *mongo.Collection {
	return db.Raw.Collection(name)
}

// EnsureIndexes idempotently creates all indexes matching the legacy Mongoose schemas.
// Existing data and indexes are never dropped or reset.
func (db *DB) EnsureIndexes(ctx context.Context) error {
	indexSets := []struct {
		coll   string
		models []mongo.IndexModel
	}{
		{
			coll: CollUsers,
			models: []mongo.IndexModel{
				{Keys: bson.D{{Key: "email", Value: 1}}, Options: options.Index().SetUnique(true)},
				{Keys: bson.D{{Key: "role", Value: 1}}},
			},
		},
		{
			coll: CollRevokedTokens,
			models: []mongo.IndexModel{
				{Keys: bson.D{{Key: "jti", Value: 1}}, Options: options.Index().SetUnique(true)},
				{Keys: bson.D{{Key: "expiresAt", Value: 1}}, Options: options.Index().SetExpireAfterSeconds(0)},
			},
		},
		{
			coll: CollEvents,
			models: []mongo.IndexModel{
				{Keys: bson.D{{Key: "ownerId", Value: 1}}},
				{Keys: bson.D{{Key: "date", Value: 1}}},
				{Keys: bson.D{{Key: "status", Value: 1}}},
				{Keys: bson.D{{Key: "verificationStatus", Value: 1}}},
				{Keys: bson.D{{Key: "ownerId", Value: 1}, {Key: "date", Value: 1}}},
				{Keys: bson.D{{Key: "ownerId", Value: 1}, {Key: "status", Value: 1}}},
			},
		},
		{
			coll: CollAgentExecutions,
			models: []mongo.IndexModel{
				{Keys: bson.D{{Key: "eventId", Value: 1}}},
				{Keys: bson.D{{Key: "runId", Value: 1}}},
				{Keys: bson.D{{Key: "agentType", Value: 1}}},
				{Keys: bson.D{{Key: "status", Value: 1}}},
				{Keys: bson.D{{Key: "eventId", Value: 1}, {Key: "createdAt", Value: -1}}},
				{Keys: bson.D{{Key: "eventId", Value: 1}, {Key: "agentType", Value: 1}, {Key: "createdAt", Value: -1}}},
			},
		},
		{
			coll: CollTasks,
			models: []mongo.IndexModel{
				{Keys: bson.D{{Key: "eventId", Value: 1}}},
				{Keys: bson.D{{Key: "priority", Value: 1}}},
				{Keys: bson.D{{Key: "status", Value: 1}}},
				{Keys: bson.D{{Key: "eventId", Value: 1}, {Key: "externalId", Value: 1}}},
				{Keys: bson.D{{Key: "eventId", Value: 1}, {Key: "status", Value: 1}, {Key: "deadline", Value: 1}}},
			},
		},
		{
			coll: CollSchedules,
			models: []mongo.IndexModel{
				{Keys: bson.D{{Key: "eventId", Value: 1}}, Options: options.Index().SetUnique(true)},
			},
		},
		{
			coll: CollBudgets,
			models: []mongo.IndexModel{
				{Keys: bson.D{{Key: "eventId", Value: 1}}, Options: options.Index().SetUnique(true)},
			},
		},
		{
			coll: CollGuests,
			models: []mongo.IndexModel{
				{Keys: bson.D{{Key: "eventId", Value: 1}}},
				{Keys: bson.D{{Key: "invitationId", Value: 1}}, Options: options.Index().SetUnique(true)},
				{Keys: bson.D{{Key: "eventId", Value: 1}, {Key: "email", Value: 1}}, Options: options.Index().SetUnique(true)},
			},
		},
		{
			coll: CollVendors,
			models: []mongo.IndexModel{
				{Keys: bson.D{{Key: "eventId", Value: 1}}},
				{Keys: bson.D{{Key: "eventId", Value: 1}, {Key: "category", Value: 1}}},
			},
		},
		{
			coll: CollRisks,
			models: []mongo.IndexModel{
				{Keys: bson.D{{Key: "eventId", Value: 1}}},
				{Keys: bson.D{{Key: "severity", Value: 1}}},
				{Keys: bson.D{{Key: "status", Value: 1}}},
				{Keys: bson.D{{Key: "eventId", Value: 1}, {Key: "severity", Value: 1}, {Key: "status", Value: 1}}},
			},
		},
		{
			coll: CollSimulations,
			models: []mongo.IndexModel{
				{Keys: bson.D{{Key: "eventId", Value: 1}}},
				{Keys: bson.D{{Key: "status", Value: 1}}},
				{Keys: bson.D{{Key: "eventId", Value: 1}, {Key: "createdAt", Value: -1}}},
			},
		},
		{
			coll: CollActivityLogs,
			models: []mongo.IndexModel{
				{Keys: bson.D{{Key: "eventId", Value: 1}}},
				{Keys: bson.D{{Key: "userId", Value: 1}}},
				{Keys: bson.D{{Key: "timestamp", Value: 1}}},
				{Keys: bson.D{{Key: "userId", Value: 1}, {Key: "timestamp", Value: -1}}},
			},
		},
	}

	for _, s := range indexSets {
		if _, err := db.Col(s.coll).Indexes().CreateMany(ctx, s.models); err != nil {
			// Ignore duplicate index spec conflicts on pre-existing Mongoose databases with different auto-generated names.
			if !strings.Contains(err.Error(), "IndexOptionsConflict") && !strings.Contains(err.Error(), "IndexKeySpecsConflict") {
				return fmt.Errorf("collection %s: %w", s.coll, err)
			}
		}
	}
	return nil
}
