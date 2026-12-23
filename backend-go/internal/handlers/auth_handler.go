package handlers

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"threeshots-backend/internal/config"
	"threeshots-backend/internal/database"
	"threeshots-backend/internal/middleware"
	"threeshots-backend/internal/services"
	"threeshots-backend/internal/utils"
)

type AuthHandler struct {
	cfg *config.Config
	db  *database.DB
}

func NewAuthHandler(cfg *config.Config, db *database.DB) *AuthHandler {
	return &AuthHandler{cfg: cfg, db: db}
}

func (h *AuthHandler) Register(c *gin.Context) {
	var body struct {
		Name     string `json:"name"`
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		utils.BadRequest(c, "Validation failed")
		return
	}
	body.Name = strings.TrimSpace(body.Name)
	body.Email = strings.ToLower(strings.TrimSpace(body.Email))
	if len(body.Name) < 2 || len(body.Name) > 120 {
		utils.BadRequest(c, "Validation failed", gin.H{"name": []string{"Name must be between 2 and 120 characters"}})
		return
	}
	if !utils.EmailRegex.MatchString(body.Email) {
		utils.BadRequest(c, "Validation failed", gin.H{"email": []string{"Invalid email address"}})
		return
	}
	if len(body.Password) < 8 || len(body.Password) > 128 {
		utils.BadRequest(c, "Validation failed", gin.H{"password": []string{"Password must be between 8 and 128 characters"}})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	res, err := services.RegisterOrganizer(ctx, h.cfg, h.db, body.Name, body.Email, body.Password)
	if err != nil {
		var se *services.ServiceError
		if errors.As(err, &se) {
			utils.JSONError(c, se.Status, se.Message)
			return
		}
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	c.JSON(http.StatusCreated, res)
}

func (h *AuthHandler) Login(c *gin.Context) {
	var body struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		utils.BadRequest(c, "Validation failed")
		return
	}
	body.Email = strings.ToLower(strings.TrimSpace(body.Email))
	if !utils.EmailRegex.MatchString(body.Email) || body.Password == "" {
		utils.BadRequest(c, "Validation failed")
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	res, err := services.AuthenticateWithCredentials(ctx, h.cfg, h.db, body.Email, body.Password)
	if err != nil {
		var se *services.ServiceError
		if errors.As(err, &se) {
			utils.JSONError(c, se.Status, se.Message)
			return
		}
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *AuthHandler) DemoLogin(c *gin.Context) {
	var body struct {
		Role string `json:"role"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || (body.Role != "admin" && body.Role != "organizer") {
		utils.BadRequest(c, "Validation failed", gin.H{"role": []string{"Role must be admin or organizer"}})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	res, err := services.AuthenticateDemoRole(ctx, h.cfg, h.db, body.Role)
	if err != nil {
		var se *services.ServiceError
		if errors.As(err, &se) {
			utils.JSONError(c, se.Status, se.Message)
			return
		}
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *AuthHandler) Logout(c *gin.Context) {
	meta := middleware.GetTokenMeta(c)
	user, _ := middleware.GetAuthUser(c)

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	if err := services.RevokeToken(ctx, h.db, meta.JTI, meta.Exp); err != nil {
		utils.InternalError(c, h.cfg.IsProduction(), err)
		return
	}
	if user.ID != "" {
		services.LogActivity(ctx, h.db, nil, user.ID, user.Name, "USER_LOGOUT", "User signed out and token revoked.")
	}
	c.JSON(http.StatusOK, gin.H{"message": "Logged out successfully"})
}

func (h *AuthHandler) Me(c *gin.Context) {
	user, _ := middleware.GetAuthUser(c)
	c.JSON(http.StatusOK, gin.H{"user": user})
}
