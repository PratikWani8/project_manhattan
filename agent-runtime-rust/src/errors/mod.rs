use thiserror::Error;
use tonic::Status;

#[derive(Debug, Error)]
pub enum RuntimeError {
    #[error("Configuration error: {0}")]
    Config(String),

    #[error("Validation error: {0}")]
    Validation(String),

    #[error("Execution not found: {0}")]
    NotFound(String),

    #[error("Execution conflict: {0}")]
    Conflict(String),

    #[error("Invalid state transition from {from} to {to}")]
    InvalidTransition { from: String, to: String },

    #[error("Unauthorized internal gRPC request")]
    Unauthorized,

    #[error("Execution cancelled: {0}")]
    Cancelled(String),

    #[error("Execution timed out after {0}s")]
    Timeout(u64),

    #[error("AI service is not configured: {0}")]
    GroqNotConfigured(String),

    #[error("Groq API error ({status}): {message}")]
    GroqHttp { status: u16, message: String },

    #[error("Agent LLM request timed out after {0}ms")]
    GroqTimeout(u64),

    #[error("Groq API rate limit persisted after retries")]
    GroqRateLimited,

    #[error("Cloudflare Workers AI is not configured: {0}")]
    CloudflareNotConfigured(String),

    #[error("Cloudflare Workers AI authentication failed: {0}")]
    CloudflareAuthFailed(String),

    #[error("Cloudflare Workers AI rate limit reached. Please wait and retry later.")]
    CloudflareRateLimited,

    #[error("Cloudflare Workers AI free-tier quota exhausted. Retry after the allowance resets or upload text-based documents (PDF/DOCX).")]
    CloudflareQuotaExhausted,

    #[error("Cloudflare Workers AI request timed out after {0}ms")]
    CloudflareTimeout(u64),

    #[error("Cloudflare Workers AI error ({status}): {message}")]
    CloudflareHttp { status: u16, message: String },

    #[error("Agent structured output validation failed: {0}")]
    StructuredOutput(String),

    #[error("Internal error: {0}")]
    Internal(String),
}

impl RuntimeError {
    pub fn code(&self) -> &'static str {
        match self {
            RuntimeError::Config(_) => "CONFIG_ERROR",
            RuntimeError::Validation(_) => "VALIDATION_ERROR",
            RuntimeError::NotFound(_) => "NOT_FOUND",
            RuntimeError::Conflict(_) => "CONFLICT",
            RuntimeError::InvalidTransition { .. } => "INVALID_STATE_TRANSITION",
            RuntimeError::Unauthorized => "UNAUTHORIZED",
            RuntimeError::Cancelled(_) => "CANCELLED",
            RuntimeError::Timeout(_) => "EXECUTION_TIMEOUT",
            RuntimeError::GroqNotConfigured(_) => "GROQ_NOT_CONFIGURED",
            RuntimeError::GroqHttp { .. } => "GROQ_HTTP_ERROR",
            RuntimeError::GroqTimeout(_) => "GROQ_TIMEOUT",
            RuntimeError::GroqRateLimited => "GROQ_RATE_LIMITED",
            RuntimeError::CloudflareNotConfigured(_) => "CLOUDFLARE_NOT_CONFIGURED",
            RuntimeError::CloudflareAuthFailed(_) => "CLOUDFLARE_AUTH_FAILED",
            RuntimeError::CloudflareRateLimited => "CLOUDFLARE_RATE_LIMITED",
            RuntimeError::CloudflareQuotaExhausted => "CLOUDFLARE_QUOTA_EXHAUSTED",
            RuntimeError::CloudflareTimeout(_) => "CLOUDFLARE_TIMEOUT",
            RuntimeError::CloudflareHttp { .. } => "CLOUDFLARE_HTTP_ERROR",
            RuntimeError::StructuredOutput(_) => "STRUCTURED_OUTPUT_ERROR",
            RuntimeError::Internal(_) => "INTERNAL_ERROR",
        }
    }

    pub fn is_fast_fail_groq(&self) -> bool {
        matches!(
            self,
            RuntimeError::GroqNotConfigured(_)
                | RuntimeError::GroqHttp {
                    status: 400 | 401 | 403 | 404,
                    ..
                }
                | RuntimeError::Cancelled(_)
        )
    }
}

impl From<RuntimeError> for Status {
    fn from(err: RuntimeError) -> Self {
        let code = err.code();
        match err {
            RuntimeError::Validation(m) => Status::invalid_argument(m_or_fmt(code, m)),
            RuntimeError::InvalidTransition { .. } => Status::invalid_argument(err.to_string()),
            RuntimeError::NotFound(m) => Status::not_found(m),
            RuntimeError::Conflict(m) => Status::already_exists(m),
            RuntimeError::Unauthorized => Status::unauthenticated("Unauthorized internal gRPC request"),
            RuntimeError::Cancelled(m) => Status::cancelled(m),
            RuntimeError::Timeout(_) | RuntimeError::GroqTimeout(_) | RuntimeError::CloudflareTimeout(_) => {
                Status::deadline_exceeded(err.to_string())
            }
            RuntimeError::GroqNotConfigured(m) | RuntimeError::CloudflareNotConfigured(m) => {
                Status::failed_precondition(m)
            }
            RuntimeError::CloudflareAuthFailed(m) => Status::unauthenticated(m),
            RuntimeError::GroqRateLimited
            | RuntimeError::CloudflareRateLimited
            | RuntimeError::CloudflareQuotaExhausted => Status::resource_exhausted(err.to_string()),
            _ => Status::internal(err.to_string()),
        }
    }
}

fn m_or_fmt(code: &str, msg: String) -> String {
    if msg.is_empty() {
        code.to_string()
    } else {
        msg
    }
}
