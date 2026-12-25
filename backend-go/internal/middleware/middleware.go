package middleware

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"

	"threeshots-backend/internal/auth"
	"threeshots-backend/internal/config"
	"threeshots-backend/internal/database"
	"threeshots-backend/internal/models"
	"threeshots-backend/internal/utils"
)

const (
	ContextUserKey      = "authUser"
	ContextTokenMetaKey = "tokenMeta"
	ContextEventKey     = "eventDoc"
	MaxJSONBodyBytes    = 2 * 1024 * 1024 // 2 MB matching Express limit
)

type TokenMeta struct {
	JTI string
	Exp int64
}

func SecurityHeaders() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("X-Content-Type-Options", "nosniff")
		c.Header("X-Frame-Options", "SAMEORIGIN")
		c.Header("Referrer-Policy", "strict-origin-when-cross-origin")
		c.Header("Cross-Origin-Resource-Policy", "same-origin")
		c.Header("X-XSS-Protection", "0")
		c.Next()
	}
}

func CORS(allowedOrigins []string) gin.HandlerFunc {
	allowed := make(map[string]bool, len(allowedOrigins))
	for _, o := range allowedOrigins {
		allowed[o] = true
	}
	return func(c *gin.Context) {
		origin := c.GetHeader("Origin")
		if origin != "" && allowed[origin] {
			c.Header("Access-Control-Allow-Origin", origin)
			c.Header("Access-Control-Allow-Credentials", "true")
			c.Header("Access-Control-Allow-Headers", "Content-Type, Authorization")
			c.Header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
			c.Header("Vary", "Origin")
		}
		if c.Request.Method == http.MethodOptions {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	}
}

func BodyLimit(maxBytes int64) gin.HandlerFunc {
	return func(c *gin.Context) {
		// Allow dedicated multipart handler on document extraction to enforce its own 25 MB limit
		if strings.HasPrefix(c.Request.URL.Path, "/api/events/extract-document-data") &&
			strings.Contains(c.ContentType(), "multipart/form-data") {
			c.Next()
			return
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxBytes)
		c.Next()
	}
}

// SanitizeInput strips unsafe MongoDB operator keys ($...), dotted keys, and prototype-pollution
// keys from JSON request bodies and rejects unsafe query parameter keys.
func SanitizeInput() gin.HandlerFunc {
	return func(c *gin.Context) {
		for key := range c.Request.URL.Query() {
			if utils.HasUnsafeQueryKey(key) {
				utils.BadRequest(c, "Validation failed")
				return
			}
		}

		ct := c.ContentType()
		if c.Request.Body != nil && strings.Contains(ct, "application/json") {
			raw, err := io.ReadAll(c.Request.Body)
			if err != nil {
				utils.JSONError(c, http.StatusRequestEntityTooLarge, "Request body exceeds maximum size")
				return
			}
			if len(bytes.TrimSpace(raw)) > 0 {
				var parsed any
				if err := json.Unmarshal(raw, &parsed); err == nil {
					cleaned := utils.StripUnsafeKeys(parsed)
					if reencoded, err := json.Marshal(cleaned); err == nil {
						c.Request.Body = io.NopCloser(bytes.NewReader(reencoded))
					} else {
						c.Request.Body = io.NopCloser(bytes.NewReader(raw))
					}
				} else {
					c.Request.Body = io.NopCloser(bytes.NewReader(raw))
				}
			}
		}

		c.Next()
	}
}

type rateBucket struct {
	count   int
	resetAt time.Time
}

type RateLimiter struct {
	mu       sync.Mutex
	buckets  map[string]*rateBucket
	max      int
	window   time.Duration
	skipTest bool
	isTest   bool
	message  string
}

func NewRateLimiter(max int, window time.Duration, isTest bool, message string) *RateLimiter {
	return &RateLimiter{
		buckets:  make(map[string]*rateBucket),
		max:      max,
		window:   window,
		skipTest: true,
		isTest:   isTest,
		message:  message,
	}
}

func (rl *RateLimiter) Handler() gin.HandlerFunc {
	return func(c *gin.Context) {
		if rl.skipTest && rl.isTest {
			c.Next()
			return
		}
		key := c.ClientIP()
		now := time.Now()

		rl.mu.Lock()
		b, ok := rl.buckets[key]
		if !ok || now.After(b.resetAt) {
			b = &rateBucket{count: 0, resetAt: now.Add(rl.window)}
			rl.buckets[key] = b
		}
		b.count++
		count := b.count
		rl.mu.Unlock()

		if count > rl.max {
			utils.JSONError(c, http.StatusTooManyRequests, rl.message)
			return
		}
		c.Next()
	}
}

func Authenticate(cfg *config.Config, db *database.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		header := c.GetHeader("Authorization")
		if header == "" || !strings.HasPrefix(header, "Bearer ") {
			utils.Unauthorized(c, "Authentication required")
			return
		}
		tokenStr := strings.TrimSpace(strings.TrimPrefix(header, "Bearer "))
		if tokenStr == "" {
			utils.Unauthorized(c, "Invalid authentication token")
			return
		}

		claims, err := auth.VerifyToken(tokenStr, cfg.JWTSecret)
		if err != nil {
			utils.Unauthorized(c, "Invalid or expired session token")
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
		defer cancel()

		if claims.JTI != "" {
			var rev models.RevokedToken
			err := db.Col(database.CollRevokedTokens).FindOne(ctx, bson.M{"jti": claims.JTI}).Decode(&rev)
			if err == nil {
				utils.Unauthorized(c, "Session has been revoked. Please sign in again.")
				return
			}
		}

		uid, err := primitive.ObjectIDFromHex(claims.UserID)
		if err != nil {
			utils.Unauthorized(c, "Invalid or expired session token")
			return
		}

		var user models.User
		if err := db.Col(database.CollUsers).FindOne(ctx, bson.M{"_id": uid}).Decode(&user); err != nil {
			utils.Unauthorized(c, "User account no longer exists")
			return
		}

		var exp int64
		if claims.ExpiresAt != nil {
			exp = claims.ExpiresAt.Unix()
		}

		c.Set(ContextUserKey, user.ToDTO())
		c.Set(ContextTokenMetaKey, TokenMeta{JTI: claims.JTI, Exp: exp})
		c.Next()
	}
}

func RequireRole(roles ...string) gin.HandlerFunc {
	return func(c *gin.Context) {
		u, ok := GetAuthUser(c)
		if !ok {
			utils.Unauthorized(c, "Authentication required")
			return
		}
		if !utils.Contains(roles, u.Role) {
			utils.Forbidden(c, "Insufficient permissions for this resource")
			return
		}
		c.Next()
	}
}

func ValidateObjectIDParam(paramNames ...string) gin.HandlerFunc {
	return func(c *gin.Context) {
		for _, name := range paramNames {
			val := c.Param(name)
			if _, err := primitive.ObjectIDFromHex(val); err != nil {
				utils.BadRequest(c, "Invalid "+name+" format")
				return
			}
		}
		c.Next()
	}
}

func VerifyEventOwnership(db *database.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		eventIDHex := c.Param("id")
		oid, err := primitive.ObjectIDFromHex(eventIDHex)
		if err != nil {
			utils.BadRequest(c, "Invalid event ID format")
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
		defer cancel()

		var event models.Event
		if err := db.Col(database.CollEvents).FindOne(ctx, bson.M{"_id": oid}).Decode(&event); err != nil {
			if err == mongo.ErrNoDocuments {
				utils.NotFound(c, "Event not found")
				return
			}
			utils.InternalError(c, true, err)
			return
		}

		user, ok := GetAuthUser(c)
		if !ok {
			utils.Unauthorized(c, "Authentication required")
			return
		}

		if event.OwnerID.Hex() != user.ID {
			utils.Forbidden(c, "Access denied: you do not own this event")
			return
		}

		c.Set(ContextEventKey, &event)
		c.Next()
	}
}

func GetAuthUser(c *gin.Context) (models.AuthUserDTO, bool) {
	v, exists := c.Get(ContextUserKey)
	if !exists {
		return models.AuthUserDTO{}, false
	}
	u, ok := v.(models.AuthUserDTO)
	return u, ok
}

func GetTokenMeta(c *gin.Context) TokenMeta {
	v, exists := c.Get(ContextTokenMetaKey)
	if !exists {
		return TokenMeta{}
	}
	m, _ := v.(TokenMeta)
	return m
}

func GetEventDoc(c *gin.Context) *models.Event {
	v, exists := c.Get(ContextEventKey)
	if !exists {
		return nil
	}
	e, _ := v.(*models.Event)
	return e
}
