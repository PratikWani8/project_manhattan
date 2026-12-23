# Windows Service Launcher (Polyglot: Rust Runtime + Go Backend + React Frontend)
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "                        ThreeShots" -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Cyan

$repoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

# 1. Start Rust Multi-Agent Orchestration Runtime (Internal gRPC Port 50051)
Write-Host "[1/3] Starting Rust Agent Runtime on 127.0.0.1:50051 (gRPC)..." -ForegroundColor Yellow
$cargoExe = if (Get-Command cargo -ErrorAction SilentlyContinue) { 'cargo' } else { Join-Path $env:USERPROFILE '.cargo\bin\cargo.exe' }
$rustDir = Join-Path $repoRoot 'agent-runtime-rust'
Start-Process powershell -WorkingDirectory $rustDir -ArgumentList @('-NoExit', '-Command', "& '$cargoExe' run")

# 2. Start Go API & Socket.IO Backend (Port 5000)
Write-Host "[2/3] Starting Go Backend on http://localhost:5000..." -ForegroundColor Yellow
$goExe = if (Get-Command go -ErrorAction SilentlyContinue) { 'go' } else { 'C:\Program Files\Go\bin\go.exe' }
$goDir = Join-Path $repoRoot 'backend-go'
Start-Process powershell -WorkingDirectory $goDir -ArgumentList @('-NoExit', '-Command', "& '$goExe' run ./cmd/server")

# 3. Start React Frontend (Port 5173)
Write-Host "[3/3] Starting Vite React Frontend on http://localhost:5173..." -ForegroundColor Yellow
$frontendDir = Join-Path $repoRoot 'frontend'
Start-Process powershell -WorkingDirectory $frontendDir -ArgumentList @('-NoExit', '-Command', 'npm run dev')

Write-Host ""
Write-Host "All 3 services launched in dedicated terminal windows!" -ForegroundColor Green
Write-Host "Open http://localhost:5173 in your browser." -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan
