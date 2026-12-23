package sockets

import (
	"context"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/zishang520/socket.io/servers/socket/v3"
	"github.com/zishang520/socket.io/v3/pkg/types"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo/options"

	"threeshots-backend/internal/auth"
	"threeshots-backend/internal/config"
	"threeshots-backend/internal/database"
	"threeshots-backend/internal/models"
)

type socketUser struct {
	UserID string
	Role   string
}

type Server struct {
	io     *socket.Server
	cfg    *config.Config
	db     *database.DB
	mu     sync.RWMutex
	users  map[socket.SocketId]socketUser
}

func NewServer(cfg *config.Config, db *database.DB) *Server {
	opts := socket.DefaultServerOptions()
	corsOrigins := make([]any, 0, len(cfg.AllowedOrigins))
	for _, o := range cfg.AllowedOrigins {
		corsOrigins = append(corsOrigins, o)
	}
	opts.SetCors(&types.Cors{
		Origin:      corsOrigins,
		Credentials: true,
	})

	io := socket.NewServer(nil, opts)
	s := &Server{
		io:    io,
		cfg:   cfg,
		db:    db,
		users: make(map[socket.SocketId]socketUser),
	}
	s.registerHandlers()
	return s
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.io.ServeHandler(nil).ServeHTTP(w, r)
}

func (s *Server) Close() {
	s.io.Close(nil)
}

func (s *Server) extractToken(client *socket.Socket) string {
	hs := client.Handshake()
	if hs != nil {
		if hs.Auth != nil {
			if tok, ok := hs.Auth["token"].(string); ok && strings.TrimSpace(tok) != "" {
				return strings.TrimSpace(tok)
			}
		}
		if hs.Headers != nil {
			authHeader := hs.Headers.Header().Get("Authorization")
			if strings.HasPrefix(authHeader, "Bearer ") {
				return strings.TrimSpace(strings.TrimPrefix(authHeader, "Bearer "))
			}
		}
	}
	return ""
}

func (s *Server) registerHandlers() {
	s.io.Use(func(client *socket.Socket, next func(*socket.ExtendedError)) {
		tokenStr := s.extractToken(client)
		if tokenStr == "" {
			next(socket.NewExtendedError("Authentication required", nil))
			return
		}

		claims, err := auth.VerifyToken(tokenStr, s.cfg.JWTSecret)
		if err != nil {
			next(socket.NewExtendedError("Invalid authentication token", nil))
			return
		}

		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()

		if claims.JTI != "" {
			var rev models.RevokedToken
			if err := s.db.Col(database.CollRevokedTokens).FindOne(ctx, bson.M{"jti": claims.JTI}).Decode(&rev); err == nil {
				next(socket.NewExtendedError("Session has been revoked", nil))
				return
			}
		}

		uid, err := primitive.ObjectIDFromHex(claims.UserID)
		if err != nil {
			next(socket.NewExtendedError("Invalid authentication token", nil))
			return
		}
		var user struct {
			ID   primitive.ObjectID `bson:"_id"`
			Role string             `bson:"role"`
		}
		err = s.db.Col(database.CollUsers).FindOne(
			ctx,
			bson.M{"_id": uid},
			options.FindOne().SetProjection(bson.M{"role": 1}),
		).Decode(&user)
		if err != nil {
			next(socket.NewExtendedError("User account no longer exists", nil))
			return
		}

		s.mu.Lock()
		s.users[client.Id()] = socketUser{UserID: user.ID.Hex(), Role: user.Role}
		s.mu.Unlock()
		next(nil)
	})

	_ = s.io.On("connection", func(clients ...any) {
		if len(clients) == 0 {
			return
		}
		client, ok := clients[0].(*socket.Socket)
		if !ok {
			return
		}

		_ = client.On("disconnect", func(_ ...any) {
			s.mu.Lock()
			delete(s.users, client.Id())
			s.mu.Unlock()
		})

		_ = client.On("join:event", func(args ...any) {
			var ack func([]any, error)
			if len(args) > 0 {
				if fn, ok := args[len(args)-1].(func([]any, error)); ok {
					ack = fn
				}
			}
			sendAck := func(res map[string]any) {
				if ack != nil {
					ack([]any{res}, nil)
				}
			}

			if len(args) == 0 {
				sendAck(map[string]any{"ok": false, "error": "Invalid event ID"})
				return
			}
			eventID, ok := args[0].(string)
			if !ok {
				sendAck(map[string]any{"ok": false, "error": "Invalid event ID"})
				return
			}
			oid, err := primitive.ObjectIDFromHex(eventID)
			if err != nil {
				sendAck(map[string]any{"ok": false, "error": "Invalid event ID"})
				return
			}

			s.mu.RLock()
			u, exists := s.users[client.Id()]
			s.mu.RUnlock()
			if !exists {
				sendAck(map[string]any{"ok": false, "error": "Authentication required"})
				return
			}

			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()

			var ev struct {
				OwnerID primitive.ObjectID `bson:"ownerId"`
			}
			err = s.db.Col(database.CollEvents).FindOne(
				ctx,
				bson.M{"_id": oid},
				options.FindOne().SetProjection(bson.M{"ownerId": 1}),
			).Decode(&ev)
			if err != nil {
				sendAck(map[string]any{"ok": false, "error": "Event not found"})
				return
			}
			if ev.OwnerID.Hex() != u.UserID {
				sendAck(map[string]any{"ok": false, "error": "Access denied"})
				return
			}

			client.Join(socket.Room("event:" + eventID))
			sendAck(map[string]any{"ok": true})
		})

		_ = client.On("leave:event", func(args ...any) {
			if len(args) == 0 {
				return
			}
			eventID, ok := args[0].(string)
			if !ok {
				return
			}
			if _, err := primitive.ObjectIDFromHex(eventID); err != nil {
				return
			}
			client.Leave(socket.Room("event:" + eventID))
		})
	})
}

func (s *Server) EmitEventUpdate(eventID, eventName string, payload any) {
	if s == nil || s.io == nil {
		return
	}
	_ = s.io.To(socket.Room("event:"+eventID)).Emit(eventName, payload)
}
