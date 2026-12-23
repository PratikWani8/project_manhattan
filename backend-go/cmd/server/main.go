package main

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"threeshots-backend/internal/agentclient"
	"threeshots-backend/internal/config"
	"threeshots-backend/internal/database"
	"threeshots-backend/internal/routes"
	"threeshots-backend/internal/sockets"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("[FATAL] Invalid configuration: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	db, err := database.Connect(ctx, cfg.MongoURI)
	cancel()
	if err != nil {
		log.Fatalf("[FATAL] MongoDB connection failed: %v", err)
	}
	log.Printf("[INFO] MongoDB connected: database=%s", db.Name)

	agentClient, err := agentclient.NewGRPCClient(cfg.AgentRuntimeAddr, cfg.AgentRuntimeToken)
	if err != nil {
		log.Printf("[WARN] gRPC agent runtime client initialization failed (%s): %v", cfg.AgentRuntimeAddr, err)
	} else {
		log.Printf("[INFO] gRPC agent runtime client configured for %s", cfg.AgentRuntimeAddr)
	}

	sock := sockets.NewServer(cfg, db)
	log.Printf("[INFO] Socket.IO v4 gateway initialized")

	router := routes.NewRouter(cfg, db, agentClient, sock)
	httpServer := &http.Server{
		Addr:              fmt.Sprintf(":%d", cfg.Port),
		Handler:           router,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      120 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Printf("[INFO] ThreeShots Go backend listening on port %d (%s)", cfg.Port, cfg.Env)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("[FATAL] HTTP server error: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop

	log.Printf("[INFO] Shutting down ThreeShots Go backend...")
	shutCtx, shutCancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer shutCancel()

	sock.Close()
	_ = httpServer.Shutdown(shutCtx)
	if agentClient != nil {
		_ = agentClient.Close()
	}
	_ = db.Disconnect(shutCtx)
	log.Printf("[INFO] Shutdown complete")
}
