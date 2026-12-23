package config

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"

	"github.com/joho/godotenv"
)

type Config struct {
	Port                  int
	MongoURI              string
	JWTSecret             string
	FrontendURL           string
	AllowedOrigins        []string
	Env                   string
	EnableDemoLogin       bool
	DemoAdminPassword     string
	DemoOrganizerPassword string
	AgentRuntimeAddr      string
	AgentRuntimeToken     string
	GroqModel             string
}

func Load() (*Config, error) {
	_ = godotenv.Load()

	env := strings.ToLower(strings.TrimSpace(getEnv("ENV", getEnv("GO_ENV", getEnv("NODE_ENV", "development")))))
	if env != "development" && env != "production" && env != "test" {
		return nil, fmt.Errorf("invalid ENV %q: must be development, production, or test", env)
	}

	port, err := strconv.Atoi(getEnv("PORT", "5000"))
	if err != nil || port <= 0 || port > 65535 {
		return nil, errors.New("PORT must be a positive integer between 1 and 65535")
	}

	mongoURI := getEnv("MONGODB_URI", "mongodb://127.0.0.1:27017/threeshots")
	if mongoURI == "" {
		return nil, errors.New("MONGODB_URI is required")
	}

	jwtSecret := strings.TrimSpace(os.Getenv("JWT_SECRET"))
	if env == "production" {
		if len(jwtSecret) < 32 || strings.Contains(jwtSecret, "replace_with_a_strong") {
			return nil, errors.New("production requires an explicit JWT_SECRET of at least 32 characters")
		}
	} else if jwtSecret != "" && len(jwtSecret) < 16 {
		return nil, errors.New("JWT_SECRET must be at least 16 characters when provided")
	} else if jwtSecret == "" {
		b := make([]byte, 32)
		if _, err := rand.Read(b); err != nil {
			return nil, fmt.Errorf("failed to generate ephemeral JWT_SECRET: %w", err)
		}
		jwtSecret = hex.EncodeToString(b)
	}

	frontendURL := getEnv("FRONTEND_URL", "http://localhost:5173")
	var origins []string
	for _, raw := range strings.Split(frontendURL, ",") {
		trimmed := strings.TrimSpace(raw)
		if trimmed != "" {
			origins = append(origins, trimmed)
		}
	}
	if len(origins) == 0 {
		origins = []string{"http://localhost:5173"}
	}

	enableDemo := env != "production"
	if rawDemo, ok := os.LookupEnv("ENABLE_DEMO_LOGIN"); ok && rawDemo != "" {
		enableDemo = strings.EqualFold(strings.TrimSpace(rawDemo), "true")
	}

	demoAdminPw := getEnv("DEMO_ADMIN_PASSWORD", "DemoAdmin@2026!")
	demoOrgPw := getEnv("DEMO_ORGANIZER_PASSWORD", "DemoOrganizer@2026!")
	if len(demoAdminPw) < 8 || len(demoOrgPw) < 8 {
		return nil, errors.New("demo passwords must be at least 8 characters")
	}

	return &Config{
		Port:                  port,
		MongoURI:              mongoURI,
		JWTSecret:             jwtSecret,
		FrontendURL:           frontendURL,
		AllowedOrigins:        origins,
		Env:                   env,
		EnableDemoLogin:       enableDemo,
		DemoAdminPassword:     demoAdminPw,
		DemoOrganizerPassword: demoOrgPw,
		AgentRuntimeAddr:      getEnv("AGENT_RUNTIME_ADDR", "127.0.0.1:50051"),
		AgentRuntimeToken:     strings.TrimSpace(os.Getenv("AGENT_RUNTIME_TOKEN")),
		GroqModel:             getEnv("GROQ_MODEL", "openai/gpt-oss-120b"),
	}, nil
}

func (c *Config) IsProduction() bool {
	return c.Env == "production"
}

func (c *Config) IsTest() bool {
	return c.Env == "test"
}

func getEnv(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}
