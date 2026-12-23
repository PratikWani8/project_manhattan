use tonic::transport::Server;
use tracing::{error, info};

use threeshots_agent_runtime::config::RuntimeConfig;
use threeshots_agent_runtime::grpc::proto::agent_runtime_service_server::AgentRuntimeServiceServer;
use threeshots_agent_runtime::grpc::AgentRuntimeGrpcService;
use threeshots_agent_runtime::observability::init_tracing;
use threeshots_agent_runtime::runtime::AgentRuntime;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    init_tracing();

    let config = RuntimeConfig::from_env().map_err(|e| {
        error!("Invalid runtime configuration: {}", e);
        e
    })?;

    let addr = config.grpc_addr;
    let max_bytes = config.max_message_bytes;
    let model = config.groq_model.clone();
    let ai_ok = config.is_general_key_configured();
    let planning_ok = config.is_planning_key_configured();
    let auth_enabled = config.internal_token.is_some();

    let runtime = AgentRuntime::new(config);
    let svc = AgentRuntimeServiceServer::new(AgentRuntimeGrpcService::new(runtime))
        .max_decoding_message_size(max_bytes)
        .max_encoding_message_size(max_bytes);

    info!(
        grpc_addr = %addr,
        model = %model,
        ai_configured = ai_ok,
        planning_key_configured = planning_ok,
        internal_auth_enabled = auth_enabled,
        "ThreeShots Rust multi-agent orchestration runtime starting"
    );

    Server::builder()
        .add_service(svc)
        .serve_with_shutdown(addr, shutdown_signal())
        .await?;

    info!("ThreeShots Rust multi-agent orchestration runtime stopped cleanly");
    Ok(())
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}
