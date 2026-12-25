package agentclient

import (
	"context"
	"fmt"
	"time"

	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/metadata"

	agentv1 "threeshots-backend/proto/agentv1"
)

type Client interface {
	StartExecution(ctx context.Context, req *agentv1.StartExecutionRequest) (*agentv1.StartExecutionResponse, error)
	GetExecutionStatus(ctx context.Context, executionID string) (*agentv1.ExecutionStatusResponse, error)
	CancelExecution(ctx context.Context, executionID, reason string) (*agentv1.CancelExecutionResponse, error)
	StreamExecutionEvents(ctx context.Context, executionID string) (agentv1.AgentRuntimeService_StreamExecutionEventsClient, error)
	RunSimulation(ctx context.Context, req *agentv1.RunSimulationRequest) (*agentv1.RunSimulationResponse, error)
	OptimizeLayout(ctx context.Context, req *agentv1.OptimizeLayoutRequest) (*agentv1.OptimizeLayoutResponse, error)
	ExtractDocumentData(ctx context.Context, req *agentv1.ExtractDocumentDataRequest) (*agentv1.ExtractDocumentDataResponse, error)
	Health(ctx context.Context) (*agentv1.HealthResponse, error)
	Close() error
}

type GRPCClient struct {
	conn   *grpc.ClientConn
	client agentv1.AgentRuntimeServiceClient
	token  string
}

func NewGRPCClient(addr, internalToken string) (*GRPCClient, error) {
	maxBytes := 8 * 1024 * 1024
	conn, err := grpc.NewClient(
		addr,
		grpc.WithTransportCredentials(insecure.NewCredentials()),
		grpc.WithDefaultCallOptions(
			grpc.MaxCallRecvMsgSize(maxBytes),
			grpc.MaxCallSendMsgSize(maxBytes),
		),
	)
	if err != nil {
		return nil, fmt.Errorf("failed to create gRPC client for %s: %w", addr, err)
	}
	return &GRPCClient{
		conn:   conn,
		client: agentv1.NewAgentRuntimeServiceClient(conn),
		token:  internalToken,
	}, nil
}

func (g *GRPCClient) withAuth(ctx context.Context) context.Context {
	if g.token == "" {
		return ctx
	}
	return metadata.AppendToOutgoingContext(ctx, "authorization", "Bearer "+g.token)
}

func (g *GRPCClient) StartExecution(ctx context.Context, req *agentv1.StartExecutionRequest) (*agentv1.StartExecutionResponse, error) {
	callCtx, cancel := context.WithTimeout(g.withAuth(ctx), 10*time.Second)
	defer cancel()
	return g.client.StartExecution(callCtx, req)
}

func (g *GRPCClient) GetExecutionStatus(ctx context.Context, executionID string) (*agentv1.ExecutionStatusResponse, error) {
	callCtx, cancel := context.WithTimeout(g.withAuth(ctx), 5*time.Second)
	defer cancel()
	return g.client.GetExecutionStatus(callCtx, &agentv1.GetExecutionStatusRequest{ExecutionId: executionID})
}

func (g *GRPCClient) CancelExecution(ctx context.Context, executionID, reason string) (*agentv1.CancelExecutionResponse, error) {
	callCtx, cancel := context.WithTimeout(g.withAuth(ctx), 5*time.Second)
	defer cancel()
	return g.client.CancelExecution(callCtx, &agentv1.CancelExecutionRequest{
		ExecutionId: executionID,
		Reason:      reason,
	})
}

func (g *GRPCClient) StreamExecutionEvents(ctx context.Context, executionID string) (agentv1.AgentRuntimeService_StreamExecutionEventsClient, error) {
	return g.client.StreamExecutionEvents(g.withAuth(ctx), &agentv1.StreamExecutionEventsRequest{
		ExecutionId: executionID,
	})
}

func (g *GRPCClient) RunSimulation(ctx context.Context, req *agentv1.RunSimulationRequest) (*agentv1.RunSimulationResponse, error) {
	callCtx, cancel := context.WithTimeout(g.withAuth(ctx), 180*time.Second)
	defer cancel()
	return g.client.RunSimulation(callCtx, req)
}

func (g *GRPCClient) OptimizeLayout(ctx context.Context, req *agentv1.OptimizeLayoutRequest) (*agentv1.OptimizeLayoutResponse, error) {
	callCtx, cancel := context.WithTimeout(g.withAuth(ctx), 90*time.Second)
	defer cancel()
	return g.client.OptimizeLayout(callCtx, req)
}

func (g *GRPCClient) ExtractDocumentData(ctx context.Context, req *agentv1.ExtractDocumentDataRequest) (*agentv1.ExtractDocumentDataResponse, error) {
	callCtx, cancel := context.WithTimeout(g.withAuth(ctx), 120*time.Second)
	defer cancel()
	return g.client.ExtractDocumentData(callCtx, req)
}

func (g *GRPCClient) Health(ctx context.Context) (*agentv1.HealthResponse, error) {
	callCtx, cancel := context.WithTimeout(g.withAuth(ctx), 2*time.Second)
	defer cancel()
	return g.client.Health(callCtx, &agentv1.HealthRequest{})
}

func (g *GRPCClient) Close() error {
	if g.conn != nil {
		return g.conn.Close()
	}
	return nil
}
