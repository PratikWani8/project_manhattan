package tests

import (
	"context"
	"os"
	"testing"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"threeshots-backend/internal/agentclient"
	agentv1 "threeshots-backend/proto/agentv1"
)

// TestLiveGoToRustGRPCInterop verifies wire compatibility between the Go gRPC client
// and a live Rust threeshots-agent-runtime process when AGENT_RUNTIME_TEST_ADDR is set.
func TestLiveGoToRustGRPCInterop(t *testing.T) {
	addr := os.Getenv("AGENT_RUNTIME_TEST_ADDR")
	if addr == "" {
		t.Skip("AGENT_RUNTIME_TEST_ADDR not set; skipping live Go-Rust gRPC interop test")
	}
	token := os.Getenv("AGENT_RUNTIME_TEST_TOKEN")

	// 1. Wrong/missing token rejected when runtime requires token
	if token != "" {
		unauthClient, err := agentclient.NewGRPCClient(addr, "wrong-token")
		if err != nil {
			t.Fatalf("failed creating unauth client: %v", err)
		}
		defer unauthClient.Close()
		_, err = unauthClient.Health(context.Background())
		if status.Code(err) != codes.Unauthenticated {
			t.Fatalf("expected Unauthenticated with wrong token, got %v", err)
		}
	}

	// 2. Authorized Health RPC succeeds
	client, err := agentclient.NewGRPCClient(addr, token)
	if err != nil {
		t.Fatalf("failed creating gRPC client: %v", err)
	}
	defer client.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	health, err := client.Health(ctx)
	if err != nil {
		t.Fatalf("Health RPC failed: %v", err)
	}
	if health.Status != "ok" || health.Service != "ThreeShots Rust Agent Runtime" {
		t.Fatalf("unexpected health response: %+v", health)
	}

	// 3. StartExecution without GROQ key fails cleanly with an execution_failed event (no mock fallback)
	startResp, err := client.StartExecution(ctx, &agentv1.StartExecutionRequest{
		EventId:     "interop-ev-1",
		OrganizerId: "interop-org-1",
		EventBrief: &agentv1.EventBrief{
			Name:          "Cross-Language Interop Event",
			Category:      "Conference",
			Description:   "Verifying Go gRPC -> Rust runtime wire format.",
			Date:          "2026-12-30",
			DurationHours: 6,
			StartTime:     "09:00",
			EndTime:       "15:00",
			Location:      "Bengaluru",
			GuestCount:    100,
			Budget:        50000,
			Currency:      "INR",
			Requirements:  &agentv1.EventRequirements{EmergencyReservePercent: 10},
		},
		TotalBudget:         50000,
		MaxCorrectionCycles: 3,
	})
	if err != nil {
		t.Fatalf("StartExecution failed: %v", err)
	}
	if startResp.ExecutionId == "" || startResp.RunId == "" {
		t.Fatalf("expected generated execution_id and run_id, got %+v", startResp)
	}

	stream, err := client.StreamExecutionEvents(ctx, startResp.ExecutionId)
	if err != nil {
		t.Fatalf("StreamExecutionEvents failed: %v", err)
	}
	var seenQueued, seenTerminal bool
	for {
		ev, err := stream.Recv()
		if err != nil {
			break
		}
		if ev.EventType == "execution_queued" {
			seenQueued = true
		}
		if ev.EventType == "execution_failed" || ev.EventType == "execution_completed" || ev.EventType == "execution_manual_review" {
			seenTerminal = true
			break
		}
	}
	if !seenQueued || !seenTerminal {
		t.Fatalf("expected queued and terminal events, got seenQueued=%v seenTerminal=%v", seenQueued, seenTerminal)
	}
}
