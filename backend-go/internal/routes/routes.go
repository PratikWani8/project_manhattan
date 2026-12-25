package routes

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"

	"threeshots-backend/internal/agentclient"
	"threeshots-backend/internal/config"
	"threeshots-backend/internal/database"
	"threeshots-backend/internal/handlers"
	"threeshots-backend/internal/middleware"
	"threeshots-backend/internal/sockets"
	"threeshots-backend/internal/utils"
)

func NewRouter(cfg *config.Config, db *database.DB, agentClient agentclient.Client, sock *sockets.Server) *gin.Engine {
	if cfg.IsProduction() {
		gin.SetMode(gin.ReleaseMode)
	} else if cfg.IsTest() {
		gin.SetMode(gin.TestMode)
	}

	r := gin.New()
	r.Use(gin.Recovery())
	if !cfg.IsTest() {
		r.Use(gin.Logger())
	}
	r.Use(middleware.SecurityHeaders())
	r.Use(middleware.CORS(cfg.AllowedOrigins))
	r.Use(middleware.BodyLimit(middleware.MaxJSONBodyBytes))
	r.Use(middleware.SanitizeInput())

	// Mount Socket.IO v4 gateway directly (never shadowed by JSON 404 handler)
	if sock != nil {
		r.Any("/socket.io/*any", gin.WrapH(sock))
		r.Any("/socket.io", gin.WrapH(sock))
	}

	apiLimiter := middleware.NewRateLimiter(240, time.Minute, cfg.IsTest(), "Rate limit exceeded. Please slow down requests.")
	authLimiter := middleware.NewRateLimiter(60, 15*time.Minute, cfg.IsTest(), "Too many authentication attempts. Please try again later.")
	orchLimiter := middleware.NewRateLimiter(25, 5*time.Minute, cfg.IsTest(), "Too many AI planning runs requested. Please wait before starting another.")

	healthH := handlers.NewHealthHandler(cfg, agentClient)
	authH := handlers.NewAuthHandler(cfg, db)
	dashH := handlers.NewDashboardHandler(cfg, db)
	adminH := handlers.NewAdminHandler(cfg, db)
	eventH := handlers.NewEventHandler(cfg, db)
	docH := handlers.NewDocumentHandler(agentClient)
	agentH := handlers.NewAgentHandler(cfg, db, agentClient, sock)
	wsH := handlers.NewWorkspaceHandler(cfg, db, agentClient, sock)

	api := r.Group("/api", apiLimiter.Handler())
	{
		api.GET("/health", healthH.Health)

		authGroup := api.Group("/auth")
		{
			authGroup.POST("/register", authLimiter.Handler(), authH.Register)
			authGroup.POST("/login", authLimiter.Handler(), authH.Login)
			authGroup.POST("/demo-login", authLimiter.Handler(), authH.DemoLogin)
			authGroup.POST("/logout", middleware.Authenticate(cfg, db), authH.Logout)
			authGroup.GET("/me", middleware.Authenticate(cfg, db), authH.Me)
		}

		dash := api.Group("/dashboard", middleware.Authenticate(cfg, db))
		{
			dash.GET("/overview", dashH.Overview)
			dash.GET("/activity", dashH.Activity)
		}

		admin := api.Group("/admin", middleware.Authenticate(cfg, db), middleware.RequireRole("admin"))
		{
			admin.GET("/overview", adminH.Overview)
			admin.PATCH("/users/:userId/role", middleware.ValidateObjectIDParam("userId"), adminH.UpdateUserRole)
		}

		events := api.Group("/events", middleware.Authenticate(cfg, db))
		{
			events.POST("/extract-document-data", orchLimiter.Handler(), docH.ExtractDocumentData)
			events.POST("", eventH.Create)
			events.GET("", eventH.List)

			scoped := events.Group("/:id", middleware.VerifyEventOwnership(db))
			{
				scoped.GET("", eventH.GetOne)
				scoped.PATCH("", eventH.Update)
				scoped.DELETE("", eventH.Delete)
				scoped.GET("/weather", eventH.Weather)

				// Agent orchestration (async 202 Accepted via Rust gRPC runtime)
				scoped.POST("/plan", orchLimiter.Handler(), agentH.StartPlan)
				scoped.GET("/plan/:executionId", agentH.GetPlanStatus)
				scoped.POST("/plan/:executionId/cancel", agentH.CancelPlan)
				scoped.GET("/agents", agentH.GetAgentsSummary)
				scoped.GET("/executions", agentH.ListExecutions)
				scoped.GET("/verification", agentH.GetVerification)
				scoped.POST("/verification/accept", agentH.AcceptManualReview)

				// Tasks
				scoped.GET("/tasks", wsH.ListTasks)
				scoped.POST("/tasks", wsH.CreateTask)
				scoped.PATCH("/tasks/:taskId", middleware.ValidateObjectIDParam("taskId"), wsH.UpdateTask)

				// Schedule & checklist
				scoped.GET("/schedule", wsH.GetSchedule)
				scoped.PATCH("/schedule", wsH.UpdateSchedule)
				scoped.POST("/schedule/validate", wsH.ValidateScheduleEndpoint)
				scoped.PATCH("/checklist/:stepId", wsH.ToggleChecklist)

				// Budget & expenses
				scoped.GET("/budget", wsH.GetBudget)
				scoped.PATCH("/budget", wsH.UpdateBudget)
				scoped.POST("/budget/optimize", wsH.OptimizeBudget)
				scoped.POST("/expenses", wsH.AddExpense)

				// Guests & QR check-in
				scoped.GET("/guests", wsH.ListGuests)
				scoped.POST("/guests", wsH.CreateGuest)
				scoped.POST("/guests/check-in", wsH.CheckInGuest)
				scoped.PATCH("/guests/:guestId", middleware.ValidateObjectIDParam("guestId"), wsH.UpdateGuest)

				// Vendors
				scoped.GET("/vendors", wsH.ListVendors)
				scoped.POST("/vendors", wsH.CreateVendor)
				scoped.PATCH("/vendors/:vendorId", middleware.ValidateObjectIDParam("vendorId"), wsH.UpdateVendor)
				scoped.DELETE("/vendors/:vendorId", middleware.ValidateObjectIDParam("vendorId"), wsH.DeleteVendor)

				// Risks
				scoped.GET("/risks", wsH.ListRisks)
				scoped.PATCH("/risks/:riskId", middleware.ValidateObjectIDParam("riskId"), wsH.UpdateRisk)

				// Simulations
				scoped.POST("/simulations", wsH.CreateSimulation)
				scoped.GET("/simulations", wsH.ListSimulations)
				scoped.GET("/simulations/:simulationId", middleware.ValidateObjectIDParam("simulationId"), wsH.GetSimulation)
				scoped.POST("/simulations/:simulationId/apply", middleware.ValidateObjectIDParam("simulationId"), wsH.ApplySimulation)

				// Reports & activity
				scoped.GET("/reports", wsH.GetReports)
				scoped.POST("/reports/generate", wsH.GenerateReport)
				scoped.POST("/post-event", wsH.PostEvent)
				scoped.GET("/activity", wsH.GetEventActivity)

				// AI Venue layout optimizer (via Rust gRPC)
				scoped.POST("/layout/optimize", orchLimiter.Handler(), agentH.OptimizeLayout)
			}
		}
	}

	r.NoRoute(func(c *gin.Context) {
		utils.JSONError(c, http.StatusNotFound, "API route not found")
	})

	return r
}
