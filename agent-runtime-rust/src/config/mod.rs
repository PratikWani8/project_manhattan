use std::env;
use std::net::SocketAddr;

use crate::errors::RuntimeError;

#[derive(Clone, Debug)]
pub struct RuntimeConfig {
    pub grpc_addr: SocketAddr,
    pub internal_token: Option<String>,
    pub groq_api_key: String,
    pub groq_planning_api_key: String,
    pub groq_model: String,
    pub groq_simulation_model: Option<String>,
    pub groq_vision_model: String,
    pub groq_base_url: String,
    pub cloudflare_account_id: String,
    pub cloudflare_api_token: String,
    pub cloudflare_vision_model: String,
    pub cloudflare_base_url: String,
    pub groq_timeout_ms: u64,
    pub max_correction_cycles: u32,
    pub execution_timeout_secs: u64,
    pub max_message_bytes: usize,
}

impl RuntimeConfig {
    pub fn from_env() -> Result<Self, RuntimeError> {
        let _ = dotenvy::dotenv();

        let grpc_addr_raw =
            env::var("GRPC_ADDR").unwrap_or_else(|_| "127.0.0.1:50051".to_string());
        let grpc_addr: SocketAddr = grpc_addr_raw
            .parse()
            .map_err(|e| RuntimeError::Config(format!("Invalid GRPC_ADDR '{}': {}", grpc_addr_raw, e)))?;

        let internal_token = env::var("AGENT_RUNTIME_TOKEN")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let groq_api_key = env::var("GROQ_API_KEY").unwrap_or_default().trim().to_string();
        let groq_planning_api_key = env::var("GROQ_PLANNING_API_KEY")
            .unwrap_or_default()
            .trim()
            .to_string();
        let groq_model = env::var("GROQ_MODEL")
            .unwrap_or_else(|_| "openai/gpt-oss-120b".to_string())
            .trim()
            .to_string();
        let groq_simulation_model = env::var("GROQ_SIMULATION_MODEL")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let groq_vision_model = env::var("GROQ_VISION_MODEL")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "meta-llama/llama-4-scout-17b-16e-instruct".to_string());
        let groq_base_url = env::var("GROQ_BASE_URL")
            .unwrap_or_else(|_| "https://api.groq.com/openai/v1/chat/completions".to_string())
            .trim()
            .to_string();

        let cloudflare_account_id = env::var("CLOUDFLARE_ACCOUNT_ID")
            .unwrap_or_default()
            .trim()
            .to_string();
        let cloudflare_api_token = env::var("CLOUDFLARE_API_TOKEN")
            .unwrap_or_default()
            .trim()
            .to_string();
        let cloudflare_vision_model = env::var("CLOUDFLARE_VISION_MODEL")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "@cf/meta/llama-4-scout-17b-16e-instruct".to_string());
        let cloudflare_base_url = env::var("CLOUDFLARE_BASE_URL")
            .unwrap_or_else(|_| "https://api.cloudflare.com/client/v4".to_string())
            .trim_end_matches('/')
            .to_string();

        let groq_timeout_ms = env::var("GROQ_TIMEOUT_MS")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .filter(|&v| v > 0)
            .unwrap_or(60_000);

        let max_correction_cycles = env::var("MAX_CORRECTION_CYCLES")
            .ok()
            .and_then(|v| v.parse::<u32>().ok())
            .filter(|&v| v >= 1 && v <= 10)
            .unwrap_or(3);

        let execution_timeout_secs = env::var("EXECUTION_TIMEOUT_SECS")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .filter(|&v| v >= 10)
            .unwrap_or(300);

        let max_message_bytes = env::var("GRPC_MAX_MESSAGE_BYTES")
            .ok()
            .and_then(|v| v.parse::<usize>().ok())
            .filter(|&v| v >= 65_536)
            .unwrap_or(8 * 1024 * 1024);

        Ok(Self {
            grpc_addr,
            internal_token,
            groq_api_key,
            groq_planning_api_key,
            groq_model,
            groq_simulation_model,
            groq_vision_model,
            groq_base_url,
            cloudflare_account_id,
            cloudflare_api_token,
            cloudflare_vision_model,
            cloudflare_base_url,
            groq_timeout_ms,
            max_correction_cycles,
            execution_timeout_secs,
            max_message_bytes,
        })
    }

    /// Returns the API key for multi-agent planning (GROQ_PLANNING_API_KEY with GROQ_API_KEY fallback).
    pub fn planning_api_key(&self) -> String {
        if !self.groq_planning_api_key.is_empty()
            && self.groq_planning_api_key != "your_groq_api_key_here"
        {
            self.groq_planning_api_key.clone()
        } else {
            self.groq_api_key.clone()
        }
    }

    pub fn is_general_key_configured(&self) -> bool {
        !self.groq_api_key.is_empty() && self.groq_api_key != "your_groq_api_key_here"
    }

    pub fn is_planning_key_configured(&self) -> bool {
        let key = self.planning_api_key();
        !key.is_empty() && key != "your_groq_api_key_here"
    }

    pub fn simulation_model(&self) -> &str {
        self.groq_simulation_model
            .as_deref()
            .unwrap_or(&self.groq_model)
    }

    pub fn vision_model(&self) -> &str {
        &self.groq_vision_model
    }

    pub fn is_cloudflare_configured(&self) -> bool {
        !self.cloudflare_account_id.is_empty()
            && !self.cloudflare_api_token.is_empty()
            && self.cloudflare_account_id != "your_cloudflare_account_id"
            && self.cloudflare_api_token != "your_cloudflare_api_token"
    }

    pub fn default_for_test() -> Self {
        Self {
            grpc_addr: "127.0.0.1:0".parse().unwrap(),
            internal_token: None,
            groq_api_key: String::new(),
            groq_planning_api_key: String::new(),
            groq_model: "openai/gpt-oss-120b".to_string(),
            groq_simulation_model: None,
            groq_vision_model: "meta-llama/llama-4-scout-17b-16e-instruct".to_string(),
            groq_base_url: "https://api.groq.com/openai/v1/chat/completions".to_string(),
            cloudflare_account_id: String::new(),
            cloudflare_api_token: String::new(),
            cloudflare_vision_model: "@cf/meta/llama-4-scout-17b-16e-instruct".to_string(),
            cloudflare_base_url: "https://api.cloudflare.com/client/v4".to_string(),
            groq_timeout_ms: 5_000,
            max_correction_cycles: 3,
            execution_timeout_secs: 60,
            max_message_bytes: 8 * 1024 * 1024,
        }
    }
}
