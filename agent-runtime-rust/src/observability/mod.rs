use tracing_subscriber::{fmt, prelude::*, EnvFilter};

pub fn init_tracing() {
    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("info,threeshots_agent_runtime=info"));

    tracing_subscriber::registry()
        .with(filter)
        .with(fmt::layer().with_target(true).with_thread_ids(false))
        .init();
}

/// Redacts sensitive API keys or bearer tokens from any log string.
pub fn redact_secrets(input: &str) -> String {
    let mut out = input.to_string();
    for env_key in ["GROQ_API_KEY", "GROQ_PLANNING_API_KEY", "AGENT_RUNTIME_TOKEN"] {
        if let Ok(secret) = std::env::var(env_key) {
            let trimmed = secret.trim();
            if trimmed.len() >= 6 {
                out = out.replace(trimmed, "[REDACTED]");
            }
        }
    }
    out
}
