package handlers

import (
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"threeshots-backend/internal/agentclient"
	"threeshots-backend/internal/config"
	"threeshots-backend/internal/database"
	"threeshots-backend/internal/middleware"
	"threeshots-backend/internal/models"
	"threeshots-backend/internal/services"
	"threeshots-backend/internal/sockets"
	"threeshots-backend/internal/utils"
	agentv1 "threeshots-backend/proto/agentv1"
)

type AgentHandler struct {
	cfg    *config.Config
	db     *database.DB
	client agentclient.Client
	sock   *sockets.Server
}

func NewAgentHandler(cfg *config.Config, db *database.DB, client agentclient.Client, sock *sockets.Server) *AgentHandler {
	return &AgentHandler{cfg: cfg, db: db, client: client, sock: sock}
}

func buildEventBriefProto(ev *models.Event) *agentv1.EventBrief {
	return &agentv1.EventBrief{
		Name:          ev.Name,
		Category:      ev.Category,
		Description:   ev.Description,
		Date:          ev.Date.UTC().Format("2006-01-02"),
		DurationHours: ev.DurationHours,
		StartTime:     ev.StartTime,
		EndTime:       ev.EndTime,
		Location:      ev.Location,
		IsOutdoor:     ev.IsOutdoor,
		GuestCount:    int32(ev.GuestCount),
		Budget:        ev.Budget,
		Currency:      ev.Currency,
		Style:         ev.Style,
		Requirements: &agentv1.EventRequirements{
			Activities:              nonNilSlice(ev.Requirements.Activities),
			Catering:                ev.Requirements.Catering,
			Venue:                   ev.Requirements.Venue,
			Equipment:               nonNilSlice(ev.Requirements.Equipment),
			Special:                 ev.Requirements.Special,
			BudgetPriorities:        nonNilSlice(ev.Requirements.BudgetPriorities),
			EmergencyReservePercent: ev.Requirements.EmergencyReservePercent,
		},
	}
}

func nonNilSlice(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

func grpcStatusToHTTP(err error) (int, string) {
	st, ok := status.FromError(err)
	if !ok {
		return http.StatusBadGateway, err.Error()
	}
	switch st.Code() {
	case codes.InvalidArgument:
		return http.StatusBadRequest, st.Message()
	case codes.NotFound:
		return http.StatusNotFound, st.Message()
	case codes.AlreadyExists:
		return http.StatusConflict, st.Message()
	case codes.Unauthenticated:
		return http.StatusBadGateway, "Internal agent runtime authentication failed"
	case codes.FailedPrecondition:
		return http.StatusServiceUnavailable, st.Message()
	case codes.ResourceExhausted:
		return http.StatusTooManyRequests, st.Message()
	case codes.DeadlineExceeded:
		return http.StatusGatewayTimeout, st.Message()
	case codes.Unavailable:
		return http.StatusServiceUnavailable, "Multi-agent orchestration runtime is currently unavailable"
	default:
		return http.StatusInternalServerError, st.Message()
	}
}

// StartPlan initiates asynchronous multi-agent execution via Rust gRPC runtime and returns 202 Accepted.
func (h *AgentHandler) StartPlan(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	user, _ := middleware.GetAuthUser(c)

	if h.client == nil {
		utils.JSONError(c, http.StatusServiceUnavailable, "Multi-agent orchestration runtime is not configured")
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	// Atomic concurrency guard preventing duplicate simultaneous runs for the same event.
	var locked models.Event
	opts := options.FindOneAndUpdate().SetReturnDocument(options.After)
	err := h.db.Col(database.CollEvents).FindOneAndUpdate(
		ctx,
		bson.M{"_id": event.ID, "verificationStatus": bson.M{"$ne": "in_progress"}},
		bson.M{"$set": bson.M{
			"status":              "planning",
			"verificationStatus":  "in_progress",
			"verificationSummary": "Multi-agent orchestration in progress.",
			"updatedAt":           time.Now().UTC(),
		}},
		opts,
	).Decode(&locked)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			utils.Conflict(c, "AI planning is already in progress for this event. Please wait for the current run to finish.")
			return
		}
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}

	startResp, err := h.client.StartExecution(ctx, &agentv1.StartExecutionRequest{
		EventId:             locked.ID.Hex(),
		OrganizerId:         user.ID,
		EventBrief:          buildEventBriefProto(&locked),
		TotalBudget:         locked.Budget,
		MaxCorrectionCycles: 3,
	})
	if err != nil {
		// Rollback lock cleanly if Rust runtime fails to accept execution.
		h.rollbackEventLock(context.Background(), locked.ID, user.ID, err.Error())
		httpCode, msg := grpcStatusToHTTP(err)
		utils.JSONError(c, httpCode, msg)
		return
	}

	services.LogActivity(ctx, h.db, &locked.ID, user.ID, "Orchestration Engine", "ORCHESTRATION_STARTED",
		"Started multi-agent planning run "+startResp.RunId+" for \""+locked.Name+"\".")

	// Consume Rust gRPC execution event stream in background goroutine (never holds HTTP open).
	go h.consumeExecutionStream(locked, user.ID, startResp.ExecutionId, startResp.RunId)

	c.JSON(http.StatusAccepted, gin.H{
		"executionId":        startResp.ExecutionId,
		"runId":              startResp.RunId,
		"eventId":            locked.ID.Hex(),
		"status":             "queued",
		"verificationStatus": "in_progress",
		"acceptedAt":         startResp.AcceptedAt,
		"message":            "Multi-agent planning started asynchronously. Subscribe to event room for live progress.",
	})
}

func (h *AgentHandler) GetPlanStatus(c *gin.Context) {
	execID := strings.TrimSpace(c.Param("executionId"))
	event := middleware.GetEventDoc(c)
	if execID == "" || h.client == nil {
		utils.BadRequest(c, "Invalid execution ID")
		return
	}
	resp, err := h.client.GetExecutionStatus(c.Request.Context(), execID)
	if err != nil {
		code, msg := grpcStatusToHTTP(err)
		utils.JSONError(c, code, msg)
		return
	}
	if resp.EventId != event.ID.Hex() {
		utils.Forbidden(c, "Execution does not belong to this event")
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"executionId":        resp.ExecutionId,
		"runId":              resp.RunId,
		"eventId":            resp.EventId,
		"status":             resp.ExecutionStatus.String(),
		"currentAgent":       resp.CurrentAgent,
		"progress":           resp.Progress,
		"verification":       resp.Verification,
		"correctionCycle":    resp.CorrectionCycle,
		"maxCorrectionCycles": resp.MaxCorrectionCycles,
		"error":              resp.Error,
		"startedAt":          resp.StartedAt,
		"updatedAt":          resp.UpdatedAt,
		"completedAt":        resp.CompletedAt,
	})
}

func (h *AgentHandler) CancelPlan(c *gin.Context) {
	execID := strings.TrimSpace(c.Param("executionId"))
	event := middleware.GetEventDoc(c)
	if execID == "" || h.client == nil {
		utils.BadRequest(c, "Invalid execution ID")
		return
	}
	statusResp, err := h.client.GetExecutionStatus(c.Request.Context(), execID)
	if err != nil {
		code, msg := grpcStatusToHTTP(err)
		utils.JSONError(c, code, msg)
		return
	}
	if statusResp.EventId != event.ID.Hex() {
		utils.Forbidden(c, "Execution does not belong to this event")
		return
	}
	resp, err := h.client.CancelExecution(c.Request.Context(), execID, "Cancelled by organizer")
	if err != nil {
		code, msg := grpcStatusToHTTP(err)
		utils.JSONError(c, code, msg)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"executionId": resp.ExecutionId,
		"cancelled":   resp.Cancelled,
		"status":      resp.ExecutionStatus.String(),
		"message":     resp.Message,
	})
}

func (h *AgentHandler) rollbackEventLock(ctx context.Context, eventID primitive.ObjectID, userID, reason string) {
	rCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	_, _ = h.db.Col(database.CollEvents).UpdateOne(
		rCtx,
		bson.M{"_id": eventID},
		bson.M{"$set": bson.M{
			"status":              "draft",
			"verificationStatus":  "unverified",
			"verificationSummary": reason,
			"updatedAt":           time.Now().UTC(),
		}},
	)
	services.LogActivity(rCtx, h.db, &eventID, userID, "Orchestration Engine", "ORCHESTRATION_FAILED", reason)
	if h.sock != nil {
		h.sock.EmitEventUpdate(eventID.Hex(), "plan:updated", map[string]any{
			"eventId":             eventID.Hex(),
			"verificationStatus":  "unverified",
			"verificationSummary": reason,
		})
	}
}

func (h *AgentHandler) consumeExecutionStream(event models.Event, userID, executionID, runID string) {
	streamCtx, cancel := context.WithTimeout(context.Background(), 6*time.Minute)
	defer cancel()

	stream, err := h.client.StreamExecutionEvents(streamCtx, executionID)
	if err != nil {
		log.Printf("[ERROR] StreamExecutionEvents(%s) failed: %v", executionID, err)
		h.rollbackEventLock(context.Background(), event.ID, userID, err.Error())
		return
	}

	var mu sync.Mutex
	recordIDs := make(map[string]primitive.ObjectID)
	terminalHandled := false

	for {
		ev, err := stream.Recv()
		if err == io.EOF {
			break
		}
		if err != nil {
			log.Printf("[ERROR] Execution stream %s error: %v", executionID, err)
			if !terminalHandled {
				h.rollbackEventLock(context.Background(), event.ID, userID, "Lost connection to agent runtime: "+err.Error())
			}
			return
		}

		// Persist per-agent execution record if present
		if ev.AgentRecord != nil {
			mu.Lock()
			h.upsertAgentRecord(streamCtx, event.ID, runID, ev.AgentRecord, recordIDs)
			mu.Unlock()
		}

		// Map gRPC event types to exact legacy Socket.IO event names for zero frontend changes
		var payload any
		if ev.PayloadJson != "" {
			_ = json.Unmarshal([]byte(ev.PayloadJson), &payload)
		}

		if h.sock != nil {
			switch ev.EventType {
			case "agent_started":
				h.sock.EmitEventUpdate(event.ID.Hex(), "agent:started", payload)
			case "agent_thinking":
				h.sock.EmitEventUpdate(event.ID.Hex(), "agent:thinking", payload)
			case "agent_review":
				h.sock.EmitEventUpdate(event.ID.Hex(), "agent:review", payload)
			case "agent_completed":
				h.sock.EmitEventUpdate(event.ID.Hex(), "agent:completed", payload)
			case "agent_failed":
				h.sock.EmitEventUpdate(event.ID.Hex(), "agent:failed", payload)
			case "agent_correction":
				h.sock.EmitEventUpdate(event.ID.Hex(), "agent:correction", payload)
			}
		}

		switch ev.EventType {
		case "execution_completed", "execution_manual_review":
			terminalHandled = true
			h.persistFinalPlan(context.Background(), event, userID, ev)
		case "execution_failed", "execution_cancelled":
			terminalHandled = true
			msg := "Orchestration failed"
			if ev.Error != nil && ev.Error.Message != "" {
				msg = ev.Error.Message
			}
			h.rollbackEventLock(context.Background(), event.ID, userID, msg)
		}
	}
}

func (h *AgentHandler) upsertAgentRecord(
	ctx context.Context,
	eventID primitive.ObjectID,
	runID string,
	rec *agentv1.AgentRunRecord,
	recordIDs map[string]primitive.ObjectID,
) {
	oid, exists := recordIDs[rec.RecordId]
	if !exists {
		oid = primitive.NewObjectID()
		recordIDs[rec.RecordId] = oid
	}

	var inputVal, outputVal, findingsVal any
	if rec.InputJson != "" {
		_ = json.Unmarshal([]byte(rec.InputJson), &inputVal)
	}
	if inputVal == nil {
		inputVal = bson.M{}
	}
	if rec.OutputJson != "" {
		_ = json.Unmarshal([]byte(rec.OutputJson), &outputVal)
	}
	if rec.ValidationFindingsJson != "" {
		_ = json.Unmarshal([]byte(rec.ValidationFindingsJson), &findingsVal)
	}

	var parentOID *primitive.ObjectID
	if rec.ParentRecordId != "" {
		if pid, ok := recordIDs[rec.ParentRecordId]; ok {
			parentOID = &pid
		}
	}

	now := time.Now().UTC()
	update := bson.M{
		"$set": bson.M{
			"eventId":            eventID,
			"runId":              runID,
			"agentType":          rec.AgentType,
			"input":              inputVal,
			"output":             outputVal,
			"status":             rec.Status,
			"durationMs":         int64(rec.DurationMs),
			"validationFindings": findingsVal,
			"retryCount":         int(rec.RetryCount),
			"cycleNumber":        int(rec.CycleNumber),
			"parentExecutionId":  parentOID,
			"errorMessage":       rec.ErrorMessage,
			"updatedAt":          now,
		},
		"$setOnInsert": bson.M{
			"_id":       oid,
			"createdAt": now,
		},
	}

	dbCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	_, _ = h.db.Col(database.CollAgentExecutions).UpdateOne(
		dbCtx,
		bson.M{"_id": oid},
		update,
		options.Update().SetUpsert(true),
	)
}

func (h *AgentHandler) persistFinalPlan(ctx context.Context, event models.Event, userID string, ev *agentv1.ExecutionEvent) {
	pCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()

	now := time.Now().UTC()
	if ev.GeneratedPlan != nil {
		gp := ev.GeneratedPlan

		// 1. Replace AI-generated tasks while preserving manual tasks
		if gp.MastermindOutputJson != "" {
			var mm struct {
				Tasks []struct {
					TaskID                   string   `json:"taskId"`
					Title                    string   `json:"title"`
					Description              string   `json:"description"`
					Priority                 string   `json:"priority"`
					AssignedRole             string   `json:"assignedRole"`
					EstimatedDurationMinutes float64  `json:"estimatedDurationMinutes"`
					DeadlineOffsetDays       float64  `json:"deadlineOffsetDays"`
					Dependencies             []string `json:"dependencies"`
					RequiredResources        []string `json:"requiredResources"`
					CompletionCriteria       string   `json:"completionCriteria"`
				} `json:"tasks"`
			}
			if json.Unmarshal([]byte(gp.MastermindOutputJson), &mm) == nil && len(mm.Tasks) > 0 {
				_, _ = h.db.Col(database.CollTasks).DeleteMany(pCtx, bson.M{"eventId": event.ID, "source": "ai"})
				docs := make([]any, 0, len(mm.Tasks))
				for _, t := range mm.Tasks {
					deadline := event.Date.Add(time.Duration(t.DeadlineOffsetDays*24) * time.Hour)
					docs = append(docs, models.Task{
						ID:                       primitive.NewObjectID(),
						EventID:                  event.ID,
						ExternalID:               t.TaskID,
						Title:                    t.Title,
						Description:              t.Description,
						Priority:                 t.Priority,
						AssignedRole:             t.AssignedRole,
						Status:                   "pending",
						EstimatedDurationMinutes: t.EstimatedDurationMinutes,
						Deadline:                 deadline,
						Dependencies:             nonNilSlice(t.Dependencies),
						Resources:                nonNilSlice(t.RequiredResources),
						CompletionCriteria:       t.CompletionCriteria,
						Source:                   "ai",
						CreatedAt:                now,
						UpdatedAt:                now,
					})
				}
				_, _ = h.db.Col(database.CollTasks).InsertMany(pCtx, docs)
			}
		}

		// 2. Upsert Schedule & checklist
		var activities []models.ScheduleActivity
		_ = json.Unmarshal([]byte(gp.ScheduleActivitiesJson), &activities)
		if activities == nil {
			activities = []models.ScheduleActivity{}
		}
		var checklist []models.ChecklistItem
		_ = json.Unmarshal([]byte(gp.ExecutionChecklistJson), &checklist)
		if checklist == nil {
			checklist = []models.ChecklistItem{}
		}
		conflicts := utils.ValidateSchedule(activities, event.StartTime, event.EndTime)
		_, _ = h.db.Col(database.CollSchedules).UpdateOne(
			pCtx,
			bson.M{"eventId": event.ID},
			bson.M{
				"$set": bson.M{
					"eventId":            event.ID,
					"activities":         activities,
					"conflicts":          conflicts,
					"executionChecklist": checklist,
					"isValid":            len(conflicts) == 0,
					"lastValidatedAt":    now,
					"updatedAt":          now,
				},
				"$setOnInsert": bson.M{"_id": primitive.NewObjectID(), "createdAt": now},
			},
			options.Update().SetUpsert(true),
		)

		// 3. Upsert Budget preserving actual expenses
		var normalizedCats []models.BudgetCategoryItem
		_ = json.Unmarshal([]byte(gp.NormalizedBudgetCategoriesJson), &normalizedCats)
		var existingBudget models.Budget
		hasExisting := h.db.Col(database.CollBudgets).FindOne(pCtx, bson.M{"eventId": event.ID}).Decode(&existingBudget) == nil
		var estimatedTotal float64
		for i := range normalizedCats {
			if hasExisting {
				for _, prev := range existingBudget.Categories {
					if prev.Category == normalizedCats[i].Category {
						normalizedCats[i].Actual = prev.Actual
						break
					}
				}
			}
			estimatedTotal += normalizedCats[i].Estimated
		}
		var wh struct {
			CostOptimizations []string `json:"costOptimizations"`
		}
		_ = json.Unmarshal([]byte(gp.WorkhorseOutputJson), &wh)
		_, _ = h.db.Col(database.CollBudgets).UpdateOne(
			pCtx,
			bson.M{"eventId": event.ID},
			bson.M{
				"$set": bson.M{
					"eventId":           event.ID,
					"currency":          event.Currency,
					"totalBudget":       event.Budget,
					"allocatedBudget":   gp.TotalAllocatedBudget,
					"estimatedExpenses": utils.Round2(estimatedTotal),
					"actualExpenses":    existingBudget.ActualExpenses,
					"emergencyReserve":  gp.EmergencyReserve,
					"categories":        normalizedCats,
					"costOptimizations": nonNilSlice(wh.CostOptimizations),
					"updatedAt":         now,
				},
				"$setOnInsert": bson.M{
					"_id":       primitive.NewObjectID(),
					"expenses":  []models.ExpenseItem{},
					"createdAt": now,
				},
			},
			options.Update().SetUpsert(true),
		)

		// 4. Replace Devil's Advocate risks
		if gp.DevilsOutputJson != "" {
			var da struct {
				Risks []struct {
					Title             string   `json:"title"`
					Category          string   `json:"category"`
					Description       string   `json:"description"`
					Probability       float64  `json:"probability"`
					Impact            float64  `json:"impact"`
					Severity          string   `json:"severity"`
					AffectedTasks     []string `json:"affectedTasks"`
					Mitigation        string   `json:"mitigation"`
					ContingencyAction string   `json:"contingencyAction"`
				} `json:"risks"`
			}
			if json.Unmarshal([]byte(gp.DevilsOutputJson), &da) == nil {
				_, _ = h.db.Col(database.CollRisks).DeleteMany(pCtx, bson.M{"eventId": event.ID, "source": "devils_advocate"})
				if len(da.Risks) > 0 {
					docs := make([]any, 0, len(da.Risks))
					for _, r := range da.Risks {
						docs = append(docs, models.Risk{
							ID:                primitive.NewObjectID(),
							EventID:           event.ID,
							Title:             r.Title,
							Category:          r.Category,
							Description:       r.Description,
							Probability:       r.Probability,
							Impact:            r.Impact,
							Severity:          r.Severity,
							AffectedTasks:     nonNilSlice(r.AffectedTasks),
							Mitigation:        r.Mitigation,
							ContingencyAction: r.ContingencyAction,
							Source:            "devils_advocate",
							IsAssumption:      true,
							Status:            "open",
							CreatedAt:         now,
							UpdatedAt:         now,
						})
					}
					_, _ = h.db.Col(database.CollRisks).InsertMany(pCtx, docs)
					if h.sock != nil {
						h.sock.EmitEventUpdate(event.ID.Hex(), "risk:created", map[string]any{"count": len(docs)})
					}
				}
			}
		}
	}

	verStatus := "requires_manual_review"
	verSummary := "Manual review required."
	verified := false
	if ev.Verification != nil {
		verified = ev.Verification.Verified
		if ev.Verification.VerificationStatus != "" {
			verStatus = ev.Verification.VerificationStatus
		}
		if ev.Verification.VerificationSummary != "" {
			verSummary = ev.Verification.VerificationSummary
		}
	}

	_, _ = h.db.Col(database.CollEvents).UpdateOne(
		pCtx,
		bson.M{"_id": event.ID},
		bson.M{"$set": bson.M{
			"status":              "planned",
			"verificationStatus":  verStatus,
			"verificationSummary": verSummary,
			"lastOrchestrationAt": now,
			"updatedAt":           now,
		}},
	)

	action := "PLAN_REQUIRES_MANUAL_REVIEW"
	if verified {
		action = "PLAN_VERIFIED"
	}
	services.LogActivity(pCtx, h.db, &event.ID, userID, "Orchestration Engine", action, verSummary)

	if h.sock != nil {
		h.sock.EmitEventUpdate(event.ID.Hex(), "plan:updated", map[string]any{
			"eventId":             event.ID.Hex(),
			"verificationStatus":  verStatus,
			"verificationSummary": verSummary,
			"cyclesExecuted":      ev.CycleNumber,
		})
		h.sock.EmitEventUpdate(event.ID.Hex(), "task:updated", map[string]any{"eventId": event.ID.Hex()})
		h.sock.EmitEventUpdate(event.ID.Hex(), "budget:updated", map[string]any{"eventId": event.ID.Hex()})
	}
}

func (h *AgentHandler) GetAgentsSummary(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	cur, err := h.db.Col(database.CollAgentExecutions).Find(
		ctx,
		bson.M{"eventId": event.ID},
		options.Find().SetSort(bson.D{{Key: "createdAt", Value: -1}}).SetLimit(30),
	)
	if err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	execs := make([]models.AgentExecution, 0)
	_ = cur.All(ctx, &execs)

	var mm, wh, da any
	for i := range execs {
		switch execs[i].AgentType {
		case "mastermind":
			if mm == nil {
				mm = execs[i]
			}
		case "workhorse":
			if wh == nil {
				wh = execs[i]
			}
		case "devils_advocate":
			if da == nil {
				da = execs[i]
			}
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"verificationStatus":  event.VerificationStatus,
		"verificationSummary": event.VerificationSummary,
		"latestByAgent": gin.H{
			"mastermind":      mm,
			"workhorse":       wh,
			"devils_advocate": da,
		},
		"totalExecutions": len(execs),
	})
}

func (h *AgentHandler) ListExecutions(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	cur, err := h.db.Col(database.CollAgentExecutions).Find(
		ctx,
		bson.M{"eventId": event.ID},
		options.Find().SetSort(bson.D{{Key: "createdAt", Value: -1}}).SetLimit(60),
	)
	if err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	execs := make([]models.AgentExecution, 0)
	_ = cur.All(ctx, &execs)
	c.JSON(http.StatusOK, gin.H{"executions": execs})
}

func (h *AgentHandler) GetVerification(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var latest models.AgentExecution
	var latestPtr any
	err := h.db.Col(database.CollAgentExecutions).FindOne(
		ctx,
		bson.M{"eventId": event.ID, "agentType": "devils_advocate"},
		options.FindOne().SetSort(bson.D{{Key: "createdAt", Value: -1}}),
	).Decode(&latest)
	if err == nil {
		latestPtr = latest
	}

	c.JSON(http.StatusOK, gin.H{
		"verificationStatus":  event.VerificationStatus,
		"verificationSummary": event.VerificationSummary,
		"lastOrchestrationAt": event.LastOrchestrationAt,
		"latestAudit":         latestPtr,
	})
}

func (h *AgentHandler) AcceptManualReview(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	user, _ := middleware.GetAuthUser(c)

	if event.VerificationStatus != "requires_manual_review" {
		utils.BadRequest(c, "Only events requiring manual review can be manually approved.")
		return
	}

	summary := "Manually reviewed and approved by " + user.Name + " on " + time.Now().UTC().Format("2006-01-02") + "."
	nextStatus := event.Status
	if nextStatus == "draft" || nextStatus == "planning" {
		nextStatus = "planned"
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var updated models.Event
	err := h.db.Col(database.CollEvents).FindOneAndUpdate(
		ctx,
		bson.M{"_id": event.ID},
		bson.M{"$set": bson.M{
			"status":              nextStatus,
			"verificationStatus":  "verified",
			"verificationSummary": summary,
			"updatedAt":           time.Now().UTC(),
		}},
		options.FindOneAndUpdate().SetReturnDocument(options.After),
	).Decode(&updated)
	if err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}

	services.LogActivity(ctx, h.db, &event.ID, user.ID, user.Name, "MANUAL_REVIEW_ACCEPTED", summary)
	if h.sock != nil {
		h.sock.EmitEventUpdate(event.ID.Hex(), "plan:updated", map[string]any{
			"verificationStatus":  updated.VerificationStatus,
			"verificationSummary": updated.VerificationSummary,
		})
	}
	c.JSON(http.StatusOK, gin.H{"event": updated})
}

func (h *AgentHandler) OptimizeLayout(c *gin.Context) {
	event := middleware.GetEventDoc(c)
	user, _ := middleware.GetAuthUser(c)
	if h.client == nil {
		utils.JSONError(c, http.StatusServiceUnavailable, "Agent runtime is unavailable")
		return
	}

	currentLayout := event.VenueLayout
	rawBody, _ := io.ReadAll(c.Request.Body)
	if len(strings.TrimSpace(string(rawBody))) > 0 {
		var body models.VenueLayout
		if err := json.Unmarshal(rawBody, &body); err == nil && body.WidthMeters > 0 {
			if body.WidthMeters < 5 || body.WidthMeters > 300 || body.DepthMeters < 5 || body.DepthMeters > 300 || len(body.Elements) > 80 {
				utils.BadRequest(c, "Invalid venue layout bounds")
				return
			}
			currentLayout = body
		}
	}

	layoutBytes, _ := json.Marshal(currentLayout)
	resp, err := h.client.OptimizeLayout(c.Request.Context(), &agentv1.OptimizeLayoutRequest{
		EventName:         event.Name,
		Category:          event.Category,
		GuestCount:        int32(event.GuestCount),
		Location:          event.Location,
		IsOutdoor:         event.IsOutdoor,
		CurrentLayoutJson: string(layoutBytes),
	})
	if err != nil {
		code, msg := grpcStatusToHTTP(err)
		utils.JSONError(c, code, msg)
		return
	}

	var proposed models.VenueLayout
	if err := json.Unmarshal([]byte(resp.ProposedLayoutJson), &proposed); err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}

	services.LogActivity(c.Request.Context(), h.db, &event.ID, user.ID, user.Name, "LAYOUT_AI_OPTIMIZED",
		"Generated AI-optimized venue layout ("+strconv.FormatFloat(proposed.WidthMeters, 'f', -1, 64)+"m x "+strconv.FormatFloat(proposed.DepthMeters, 'f', -1, 64)+"m).")

	c.JSON(http.StatusOK, gin.H{
		"proposedLayout": proposed,
		"rationale":      resp.Rationale,
		"changes":        nonNilSlice(resp.Changes),
		"warnings":       nonNilSlice(resp.Warnings),
	})
}
