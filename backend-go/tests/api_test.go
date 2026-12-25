package tests

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"threeshots-backend/internal/agentclient"
	"threeshots-backend/internal/auth"
	"threeshots-backend/internal/config"
	"threeshots-backend/internal/database"
	"threeshots-backend/internal/models"
	"threeshots-backend/internal/routes"
	"threeshots-backend/internal/utils"
	agentv1 "threeshots-backend/proto/agentv1"
)

type stubAgentClient struct{}

func (s *stubAgentClient) StartExecution(_ context.Context, req *agentv1.StartExecutionRequest) (*agentv1.StartExecutionResponse, error) {
	return &agentv1.StartExecutionResponse{
		ExecutionId:     "exec-test-1",
		RunId:           "run_test01",
		ExecutionStatus: agentv1.ExecutionState_EXECUTION_STATE_QUEUED,
		AcceptedAt:      time.Now().UTC().Format(time.RFC3339),
		Message:         "queued",
	}, nil
}

func (s *stubAgentClient) GetExecutionStatus(_ context.Context, id string) (*agentv1.ExecutionStatusResponse, error) {
	return &agentv1.ExecutionStatusResponse{
		ExecutionId:     id,
		ExecutionStatus: agentv1.ExecutionState_EXECUTION_STATE_COMPLETED,
	}, nil
}

func (s *stubAgentClient) CancelExecution(_ context.Context, id, _ string) (*agentv1.CancelExecutionResponse, error) {
	return &agentv1.CancelExecutionResponse{
		ExecutionId:     id,
		Cancelled:       true,
		ExecutionStatus: agentv1.ExecutionState_EXECUTION_STATE_CANCELLED,
	}, nil
}

func (s *stubAgentClient) StreamExecutionEvents(_ context.Context, _ string) (agentv1.AgentRuntimeService_StreamExecutionEventsClient, error) {
	return nil, nil
}

func (s *stubAgentClient) RunSimulation(_ context.Context, _ *agentv1.RunSimulationRequest) (*agentv1.RunSimulationResponse, error) {
	return &agentv1.RunSimulationResponse{
		Feasible:           true,
		VerificationStatus: "verified",
		AuditSummary:       "Clean simulation",
		GeneratedPlanJson:  "{}",
		ComparisonJson:     "{}",
	}, nil
}

func (s *stubAgentClient) OptimizeLayout(_ context.Context, _ *agentv1.OptimizeLayoutRequest) (*agentv1.OptimizeLayoutResponse, error) {
	return &agentv1.OptimizeLayoutResponse{
		ProposedLayoutJson: `{"widthMeters":30,"depthMeters":20,"elements":[]}`,
		Rationale:          "Clean",
		Changes:            []string{"Adjusted layout"},
		Warnings:           []string{},
	}, nil
}

func (s *stubAgentClient) ExtractDocumentData(_ context.Context, _ *agentv1.ExtractDocumentDataRequest) (*agentv1.ExtractDocumentDataResponse, error) {
	return &agentv1.ExtractDocumentDataResponse{
		ExtractedDataJson: `{"name":{"value":"AI Innovation Summit","confidence":0.96,"sourceDocument":"proposal.pdf","needsReview":false,"conflicts":[]}}`,
		Warnings:          []string{},
	}, nil
}

func (s *stubAgentClient) Health(_ context.Context) (*agentv1.HealthResponse, error) {
	return &agentv1.HealthResponse{
		Status:                "ok",
		Service:               "ThreeShots Rust Agent Runtime",
		AiConfigured:          true,
		PlanningKeyConfigured: true,
		Model:                 "openai/gpt-oss-120b",
	}, nil
}

func (s *stubAgentClient) Close() error { return nil }

var _ agentclient.Client = (*stubAgentClient)(nil)

func testConfig() *config.Config {
	return &config.Config{
		Port:                  5000,
		MongoURI:              "mongodb://127.0.0.1:27017/threeshots_test",
		JWTSecret:             "super_secret_test_key_at_least_32_characters_long",
		AllowedOrigins:        []string{"http://localhost:5173"},
		Env:                   "test",
		EnableDemoLogin:       true,
		DemoAdminPassword:     "DemoAdmin@2026!",
		DemoOrganizerPassword: "DemoOrganizer@2026!",
		GroqModel:             "openai/gpt-oss-120b",
	}
}

func TestJWTAndPasswordSecurity(t *testing.T) {
	secret := "super_secret_test_key_at_least_32_characters_long"
	tok, err := auth.SignToken("507f1f77bcf86cd799439011", "organizer", "user@example.com", secret)
	if err != nil {
		t.Fatalf("SignToken failed: %v", err)
	}
	claims, err := auth.VerifyToken(tok, secret)
	if err != nil {
		t.Fatalf("VerifyToken failed: %v", err)
	}
	if claims.UserID != "507f1f77bcf86cd799439011" || claims.Role != "organizer" || claims.JTI == "" {
		t.Fatalf("unexpected claims: %+v", claims)
	}

	// Wrong secret rejected
	if _, err := auth.VerifyToken(tok, "different_wrong_secret_key_1234567890"); err == nil {
		t.Fatalf("expected error for wrong secret")
	}

	// Expired JWT rejected
	expired := jwt.NewWithClaims(jwt.SigningMethodHS256, auth.Claims{
		UserID: "507f1f77bcf86cd799439011",
		Role:   "organizer",
		Email:  "user@example.com",
		RegisteredClaims: jwt.RegisteredClaims{
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(-10 * time.Minute)),
		},
	})
	expStr, _ := expired.SignedString([]byte(secret))
	if _, err := auth.VerifyToken(expStr, secret); err == nil {
		t.Fatalf("expected error for expired token")
	}

	// Bcrypt hash/verify
	hash, err := auth.HashPassword("StrongPass@123")
	if err != nil {
		t.Fatalf("HashPassword failed: %v", err)
	}
	if !auth.CheckPassword("StrongPass@123", hash) {
		t.Fatalf("expected password check to succeed")
	}
	if auth.CheckPassword("WrongPass!", hash) {
		t.Fatalf("expected wrong password check to fail")
	}
}

func TestSanitizationAndValidators(t *testing.T) {
	dirty := map[string]any{
		"name":        "Valid",
		"$ne":         nil,
		"nested.path": "evil",
		"__proto__":   map[string]any{"polluted": true},
		"inner": map[string]any{
			"$gt": "",
			"ok":  true,
		},
	}
	clean := utils.StripUnsafeKeys(dirty).(map[string]any)
	if _, exists := clean["$ne"]; exists {
		t.Fatalf("expected $ne to be stripped")
	}
	if _, exists := clean["nested.path"]; exists {
		t.Fatalf("expected dotted key to be stripped")
	}
	if _, exists := clean["__proto__"]; exists {
		t.Fatalf("expected __proto__ to be stripped")
	}
	inner := clean["inner"].(map[string]any)
	if _, exists := inner["$gt"]; exists {
		t.Fatalf("expected nested $gt to be stripped")
	}
	if inner["ok"] != true {
		t.Fatalf("expected safe key to be preserved")
	}

	if !utils.HasUnsafeQueryKey("status[$ne]") {
		t.Fatalf("expected status[$ne] to be flagged unsafe")
	}

	if utils.IsEndAfterStart("18:00", "09:00") {
		t.Fatalf("expected end before start to be rejected")
	}
	if !utils.IsEndAfterStart("09:00", "17:00") {
		t.Fatalf("expected 09:00 -> 17:00 to be valid")
	}
}

func TestDeterministicScheduleAndBudgetOptimizer(t *testing.T) {
	conflicts := utils.ValidateSchedule([]models.ScheduleActivity{
		{
			ID: "S1", Title: "Keynote", Date: "2026-12-20", StartTime: "10:00", EndTime: "11:30",
			DurationMinutes: 90, ExclusiveResources: []string{"Main Stage"}, IsPreparation: false,
		},
		{
			ID: "S2", Title: "Panel", Date: "2026-12-20", StartTime: "11:00", EndTime: "12:00",
			DurationMinutes: 60, ExclusiveResources: []string{"main stage"}, IsPreparation: false,
		},
		{
			ID: "S3", Title: "Late Slot", Date: "2026-12-20", StartTime: "18:30", EndTime: "19:30",
			DurationMinutes: 60, ExclusiveResources: []string{}, IsPreparation: false,
		},
	}, "09:00", "18:00")
	if len(conflicts) != 2 {
		t.Fatalf("expected 2 schedule conflicts, got %d: %+v", len(conflicts), conflicts)
	}

	cats := []models.BudgetCategoryItem{
		{Category: "Venue", Allocated: 50000, Estimated: 50000, Flexible: false},
		{Category: "Catering", Allocated: 30000, Estimated: 30000, Flexible: true},
		{Category: "Emergency reserve", Allocated: 10000, Estimated: 10000, Flexible: false},
	}
	proposal := utils.BuildBudgetOptimizationProposal(cats, 70000)
	if proposal == nil {
		t.Fatalf("expected budget optimization proposal")
	}
	if proposal.OverspendAmount != 20000 {
		t.Fatalf("expected overspend 20000, got %.2f", proposal.OverspendAmount)
	}
	if len(proposal.ProposedAllocations) != 1 || proposal.ProposedAllocations[0].Category != "Catering" {
		t.Fatalf("expected flexible Catering reduction, got %+v", proposal.ProposedAllocations)
	}
}

func TestExtractDBNameAndBudgetCategories(t *testing.T) {
	if got := database.ExtractDBName("mongodb://127.0.0.1:27017/threeshots"); got != "threeshots" {
		t.Fatalf("unexpected db name: %s", got)
	}
	if got := database.ExtractDBName("mongodb+srv://user:pass@cluster.mongodb.net/prod_events?retryWrites=true"); got != "prod_events" {
		t.Fatalf("unexpected db name: %s", got)
	}
	if len(models.BudgetCategories) != 11 {
		t.Fatalf("expected exactly 11 budget categories, got %d", len(models.BudgetCategories))
	}
}

func TestRoutesHealthSecurityAndAuthMiddleware(t *testing.T) {
	cfg := testConfig()
	router := routes.NewRouter(cfg, nil, &stubAgentClient{}, nil)

	// 1. Health endpoint reports ok and agentRuntime ok
	w := httptest.NewRecorder()
	req, _ := http.NewRequest(http.MethodGet, "/api/health", nil)
	router.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 from /api/health, got %d: %s", w.Code, w.Body.String())
	}
	var health map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &health); err != nil {
		t.Fatalf("invalid health JSON: %v", err)
	}
	if health["status"] != "ok" || health["agentRuntime"] != "ok" || health["aiConfigured"] != true {
		t.Fatalf("unexpected health response: %+v", health)
	}
	if w.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("missing security header X-Content-Type-Options")
	}

	// 2. Unauthenticated protected route returns 401
	w2 := httptest.NewRecorder()
	req2, _ := http.NewRequest(http.MethodGet, "/api/events", nil)
	router.ServeHTTP(w2, req2)
	if w2.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for unauthenticated /api/events, got %d", w2.Code)
	}

	// 3. NoSQL operator query injection rejected with 400
	w3 := httptest.NewRecorder()
	req3, _ := http.NewRequest(http.MethodGet, "/api/events?status[$ne]=draft", nil)
	router.ServeHTTP(w3, req3)
	if w3.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for unsafe query key, got %d", w3.Code)
	}

	// 4. Malformed JWT returns 401
	w4 := httptest.NewRecorder()
	req4, _ := http.NewRequest(http.MethodGet, "/api/events", nil)
	req4.Header.Set("Authorization", "Bearer not.a.jwt")
	router.ServeHTTP(w4, req4)
	if w4.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for malformed JWT, got %d", w4.Code)
	}

	// 5. NoSQL operator login payload rejected with 400
	w5 := httptest.NewRecorder()
	req5, _ := http.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewBufferString(`{"email":{"$ne":null},"password":{"$gt":""}}`))
	req5.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(w5, req5)
	if w5.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for NoSQL login payload, got %d", w5.Code)
	}

	// 6. Unknown route returns 404 JSON
	w6 := httptest.NewRecorder()
	req6, _ := http.NewRequest(http.MethodGet, "/api/does-not-exist", nil)
	router.ServeHTTP(w6, req6)
	if w6.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d", w6.Code)
	}
}
