package handlers

import (
	"context"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"

	"threeshots-backend/internal/agentclient"
	"threeshots-backend/internal/config"
)

type HealthHandler struct {
	cfg    *config.Config
	client agentclient.Client
}

func NewHealthHandler(cfg *config.Config, client agentclient.Client) *HealthHandler {
	return &HealthHandler{cfg: cfg, client: client}
}

func (h *HealthHandler) Health(c *gin.Context) {
	aiConfigured := false
	runtimeStatus := "unavailable"
	model := h.cfg.GroqModel

	if h.client != nil {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 2*time.Second)
		defer cancel()
		if resp, err := h.client.Health(ctx); err == nil {
			runtimeStatus = resp.Status
			aiConfigured = resp.AiConfigured || resp.PlanningKeyConfigured
			if resp.Model != "" {
				model = resp.Model
			}
		}
	}

	out := gin.H{
		"status":       "ok",
		"service":      "ThreeShots API",
		"aiConfigured": aiConfigured,
		"agentRuntime": runtimeStatus,
		"timestamp":    time.Now().UTC().Format(time.RFC3339),
	}
	if !h.cfg.IsProduction() {
		out["model"] = model
	}
	c.JSON(http.StatusOK, out)
}
