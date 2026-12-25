use async_trait::async_trait;
use reqwest::Client;
use serde::de::DeserializeOwned;
use serde_json::{json, Value};
use std::time::Duration;
use tracing::{debug, warn};

use crate::config::RuntimeConfig;
use crate::contracts::TokenUsage;
use crate::errors::RuntimeError;
use crate::observability::redact_secrets;

#[derive(Debug, Clone)]
pub struct LlmCallParams {
    pub system_prompt: String,
    pub user_prompt: String,
    pub temperature: f64,
    pub timeout_ms: u64,
    pub api_key: String,
    pub model: String,
}

#[derive(Debug, Clone)]
pub struct LlmResponse {
    pub content: String,
    pub token_usage: TokenUsage,
}

#[async_trait]
pub trait LlmTransport: Send + Sync {
    async fn complete(&self, params: LlmCallParams) -> Result<LlmResponse, RuntimeError>;

    async fn complete_with_image(
        &self,
        _params: LlmCallParams,
        _image_data_url: &str,
    ) -> Result<LlmResponse, RuntimeError> {
        Err(RuntimeError::GroqHttp {
            status: 0,
            message: "Image OCR transport is not implemented for this LlmTransport".to_string(),
        })
    }
}

pub struct GroqHttpTransport {
    client: Client,
    base_url: String,
}

impl GroqHttpTransport {
    pub fn new(base_url: String) -> Self {
        let client = Client::builder()
            .pool_idle_timeout(Duration::from_secs(60))
            .build()
            .unwrap_or_else(|_| Client::new());
        Self { client, base_url }
    }

    fn is_reasoning_model(model: &str) -> bool {
        let lower = model.to_lowercase();
        lower.contains("gpt-oss") || lower.contains("qwen")
    }

    fn parse_retry_delay_ms(retry_after: Option<&str>, error_text: &str) -> u64 {
        if let Some(header) = retry_after {
            if let Ok(sec) = header.trim().parse::<f64>() {
                if sec > 0.0 {
                    return ((sec * 1000.0).ceil() as u64 + 500).min(25_000);
                }
            }
        }
        if let Ok(re) = regex::Regex::new(r"(?i)try again in ([\d.]+)s") {
            if let Some(caps) = re.captures(error_text) {
                if let Some(m) = caps.get(1) {
                    if let Ok(sec) = m.as_str().parse::<f64>() {
                        if sec > 0.0 {
                            return ((sec * 1000.0).ceil() as u64 + 500).min(25_000);
                        }
                    }
                }
            }
        }
        5_000
    }
}

#[async_trait]
impl LlmTransport for GroqHttpTransport {
    async fn complete(&self, params: LlmCallParams) -> Result<LlmResponse, RuntimeError> {
        let resolved_key = params.api_key.trim();
        if resolved_key.is_empty() || resolved_key == "your_groq_api_key_here" {
            return Err(RuntimeError::GroqNotConfigured(
                "GROQ_API_KEY is missing in agent runtime environment.".to_string(),
            ));
        }

        let max_rate_limit_retries = 4u32;
        let mut use_json_object_format = true;
        let mut json_validate_retried = false;
        let is_reasoning = Self::is_reasoning_model(&params.model);

        for rl_attempt in 0..=max_rate_limit_retries {
            let mut body = json!({
                "model": params.model,
                "temperature": params.temperature,
                "max_tokens": if is_reasoning { 3500 } else { 2500 },
                "messages": [
                    { "role": "system", "content": params.system_prompt },
                    { "role": "user", "content": params.user_prompt }
                ]
            });

            if use_json_object_format {
                body["response_format"] = json!({ "type": "json_object" });
            }
            if is_reasoning {
                body["reasoning_effort"] = json!("low");
            }

            let resp = self
                .client
                .post(&self.base_url)
                .header("Content-Type", "application/json")
                .bearer_auth(resolved_key)
                .timeout(Duration::from_millis(params.timeout_ms))
                .json(&body)
                .send()
                .await
                .map_err(|err| {
                    if err.is_timeout() {
                        RuntimeError::GroqTimeout(params.timeout_ms)
                    } else {
                        RuntimeError::GroqHttp {
                            status: 0,
                            message: redact_secrets(&err.to_string()),
                        }
                    }
                })?;

            let status = resp.status();
            let retry_after = resp
                .headers()
                .get("retry-after")
                .and_then(|h| h.to_str().ok())
                .map(|s| s.to_string());

            if status.as_u16() == 429 && rl_attempt < max_rate_limit_retries {
                let err_text = resp.text().await.unwrap_or_default();
                let delay_ms = Self::parse_retry_delay_ms(retry_after.as_deref(), &err_text);
                warn!(
                    attempt = rl_attempt + 1,
                    delay_ms,
                    model = %params.model,
                    "Groq API rate limited (429); backing off"
                );
                tokio::time::sleep(Duration::from_millis(delay_ms)).await;
                continue;
            }

            if !status.is_success() {
                let err_text = resp.text().await.unwrap_or_default();
                if status.as_u16() == 400
                    && err_text.contains("json_validate_failed")
                    && !json_validate_retried
                {
                    debug!("Groq json_validate_failed; retrying without response_format");
                    use_json_object_format = false;
                    json_validate_retried = true;
                    continue;
                }
                let snippet: String = redact_secrets(&err_text).chars().take(300).collect();
                return Err(RuntimeError::GroqHttp {
                    status: status.as_u16(),
                    message: snippet,
                });
            }

            let data: Value = resp.json().await.map_err(|err| {
                RuntimeError::StructuredOutput(format!("Failed to parse Groq JSON body: {}", err))
            })?;

            let content = data
                .pointer("/choices/0/message/content")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| {
                    RuntimeError::StructuredOutput("Groq API returned an empty response".to_string())
                })?;

            let usage = TokenUsage {
                prompt_tokens: data
                    .pointer("/usage/prompt_tokens")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0),
                completion_tokens: data
                    .pointer("/usage/completion_tokens")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0),
                total_tokens: data
                    .pointer("/usage/total_tokens")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0),
            };

            return Ok(LlmResponse {
                content,
                token_usage: usage,
            });
        }

        Err(RuntimeError::GroqRateLimited)
    }

    async fn complete_with_image(
        &self,
        params: LlmCallParams,
        image_data_url: &str,
    ) -> Result<LlmResponse, RuntimeError> {
        let resolved_key = params.api_key.trim();
        if resolved_key.is_empty() || resolved_key == "your_groq_api_key_here" {
            return Err(RuntimeError::GroqNotConfigured(
                "GROQ_API_KEY is missing in agent runtime environment.".to_string(),
            ));
        }

        let body = json!({
            "model": params.model,
            "temperature": params.temperature,
            "max_tokens": 2500,
            "messages": [
                { "role": "system", "content": params.system_prompt },
                {
                    "role": "user",
                    "content": [
                        { "type": "text", "text": params.user_prompt },
                        { "type": "image_url", "image_url": { "url": image_data_url } }
                    ]
                }
            ]
        });

        let resp = self
            .client
            .post(&self.base_url)
            .header("Content-Type", "application/json")
            .bearer_auth(resolved_key)
            .timeout(Duration::from_millis(params.timeout_ms))
            .json(&body)
            .send()
            .await
            .map_err(|err| {
                if err.is_timeout() {
                    RuntimeError::GroqTimeout(params.timeout_ms)
                } else {
                    RuntimeError::GroqHttp {
                        status: 0,
                        message: redact_secrets(&err.to_string()),
                    }
                }
            })?;

        let status = resp.status();
        if status.as_u16() == 429 {
            return Err(RuntimeError::GroqRateLimited);
        }
        if !status.is_success() {
            let err_text = resp.text().await.unwrap_or_default();
            let snippet: String = redact_secrets(&err_text).chars().take(300).collect();
            return Err(RuntimeError::GroqHttp {
                status: status.as_u16(),
                message: snippet,
            });
        }

        let data: Value = resp.json().await.map_err(|err| {
            RuntimeError::StructuredOutput(format!("Failed to parse Groq vision JSON body: {}", err))
        })?;

        let content = data
            .pointer("/choices/0/message/content")
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_string();

        let usage = TokenUsage {
            prompt_tokens: data
                .pointer("/usage/prompt_tokens")
                .and_then(|v| v.as_u64())
                .unwrap_or(0),
            completion_tokens: data
                .pointer("/usage/completion_tokens")
                .and_then(|v| v.as_u64())
                .unwrap_or(0),
            total_tokens: data
                .pointer("/usage/total_tokens")
                .and_then(|v| v.as_u64())
                .unwrap_or(0),
        };

        Ok(LlmResponse {
            content,
            token_usage: usage,
        })
    }
}

pub fn extract_json_string(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.starts_with('{') && trimmed.ends_with('}') {
        return trimmed.to_string();
    }
    if let Ok(re) = regex::Regex::new(r"(?is)```(?:json)?\s*([\s\S]*?)```") {
        if let Some(caps) = re.captures(trimmed) {
            if let Some(m) = caps.get(1) {
                return m.as_str().trim().to_string();
            }
        }
    }
    if let (Some(first), Some(last)) = (trimmed.find('{'), trimmed.rfind('}')) {
        if last > first {
            return trimmed[first..=last].to_string();
        }
    }
    trimmed.to_string()
}

pub async fn call_structured_agent<T, F>(
    config: &RuntimeConfig,
    transport: &dyn LlmTransport,
    system_prompt: &str,
    user_prompt: &str,
    api_key: String,
    validate: F,
    max_attempts: u32,
) -> Result<(T, TokenUsage), RuntimeError>
where
    T: DeserializeOwned,
    F: Fn(&T) -> Result<(), String>,
{
    let attempts = max_attempts.max(1);
    let mut last_error: Option<RuntimeError> = None;
    let mut cumulative_usage = TokenUsage::default();

    for attempt in 1..=attempts {
        let prompt_with_repair = if attempt == 1 {
            user_prompt.to_string()
        } else {
            let reason = last_error
                .as_ref()
                .map(|e| e.to_string())
                .unwrap_or_else(|| "invalid JSON".to_string());
            format!(
                "{}\n\nPrevious response failed schema validation: {}. Return ONLY valid JSON strictly matching the required schema.",
                user_prompt, reason
            )
        };

        let call_result = transport
            .complete(LlmCallParams {
                system_prompt: system_prompt.to_string(),
                user_prompt: prompt_with_repair,
                temperature: 0.25,
                timeout_ms: config.groq_timeout_ms,
                api_key: api_key.clone(),
                model: config.groq_model.clone(),
            })
            .await;

        match call_result {
            Ok(resp) => {
                cumulative_usage.add(&resp.token_usage);
                let json_text = extract_json_string(&resp.content);
                match serde_json::from_str::<T>(&json_text) {
                    Ok(parsed) => match validate(&parsed) {
                        Ok(()) => return Ok((parsed, cumulative_usage)),
                        Err(msg) => {
                            last_error = Some(RuntimeError::StructuredOutput(msg));
                        }
                    },
                    Err(err) => {
                        last_error = Some(RuntimeError::StructuredOutput(err.to_string()));
                    }
                }
            }
            Err(err) => {
                if err.is_fast_fail_groq() {
                    return Err(err);
                }
                last_error = Some(err);
            }
        }
    }

    let msg = last_error
        .map(|e| e.to_string())
        .unwrap_or_else(|| "unknown error".to_string());
    Err(RuntimeError::StructuredOutput(msg))
}
