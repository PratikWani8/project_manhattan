use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

use async_trait::async_trait;
use serde_json::json;

use threeshots_agent_runtime::agents::document_extractor::{
    run_document_extraction, DocumentInput,
};
use threeshots_agent_runtime::cloudflare::{
    VisionExtractParams, VisionExtractResponse, VisionExtractor,
};
use threeshots_agent_runtime::config::RuntimeConfig;
use threeshots_agent_runtime::contracts::TokenUsage;
use threeshots_agent_runtime::errors::RuntimeError;
use threeshots_agent_runtime::groq::{LlmCallParams, LlmResponse, LlmTransport};

struct MockDocTransport;

#[async_trait]
impl LlmTransport for MockDocTransport {
    async fn complete(&self, _params: LlmCallParams) -> Result<LlmResponse, RuntimeError> {
        let payload = json!({
            "extractedData": {
                "name": {
                    "value": "Pune FutureTech Summit 2027",
                    "confidence": 0.96,
                    "sourceDocument": "proposal.pdf",
                    "source": { "document": "proposal.pdf", "page": 1 },
                    "needsReview": false,
                    "conflicts": []
                },
                "guestCount": {
                    "value": 300,
                    "confidence": 0.62,
                    "sourceDocument": "flyer.png",
                    "reason": "OCR estimate",
                    "needsReview": false,
                    "conflicts": []
                },
                "budget": {
                    "value": 250000,
                    "confidence": 0.85,
                    "sourceDocument": "proposal.pdf",
                    "needsReview": false,
                    "conflicts": [
                        { "value": 200000, "sourceDocument": "notes.docx", "confidence": 0.72 }
                    ]
                }
            },
            "warnings": []
        });
        Ok(LlmResponse {
            content: payload.to_string(),
            token_usage: TokenUsage {
                prompt_tokens: 120,
                completion_tokens: 80,
                total_tokens: 200,
            },
        })
    }
}

struct MockCloudflareVision {
    calls: Arc<AtomicUsize>,
    fail_with_quota: bool,
}

#[async_trait]
impl VisionExtractor for MockCloudflareVision {
    fn is_configured(&self) -> bool {
        true
    }

    fn model_name(&self) -> &str {
        "@cf/meta/llama-4-scout-17b-16e-instruct"
    }

    async fn extract_image_text(
        &self,
        _params: VisionExtractParams,
    ) -> Result<VisionExtractResponse, RuntimeError> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        if self.fail_with_quota {
            return Err(RuntimeError::CloudflareQuotaExhausted);
        }
        Ok(VisionExtractResponse {
            text: "Maximum Participants: 300".to_string(),
            model: self.model_name().to_string(),
            token_usage: TokenUsage {
                prompt_tokens: 40,
                completion_tokens: 10,
                total_tokens: 50,
            },
        })
    }
}

#[tokio::test]
async fn extracts_documents_with_cloudflare_vision_and_flags_review_and_conflicts() {
    let mut cfg = RuntimeConfig::default_for_test();
    cfg.groq_api_key = "test-key".to_string();

    let cf_calls = Arc::new(AtomicUsize::new(0));
    let vision = MockCloudflareVision {
        calls: cf_calls.clone(),
        fail_with_quota: false,
    };

    let docs = vec![
        DocumentInput {
            filename: "proposal.pdf".to_string(),
            mime_type: "application/pdf".to_string(),
            extracted_text: "Conference Title: Pune FutureTech Summit 2027. Budget: 250000"
                .to_string(),
            image_data_url: String::new(),
            requires_ocr: false,
        },
        DocumentInput {
            filename: "flyer.png".to_string(),
            mime_type: "image/png".to_string(),
            extracted_text: String::new(),
            image_data_url: "data:image/png;base64,iVBORw0KGgo=".to_string(),
            requires_ocr: true,
        },
    ];

    let schema = json!([
        { "key": "name", "label": "Event Name", "description": "Title", "type": "string" },
        { "key": "guestCount", "label": "Estimated Guests", "description": "Capacity", "type": "integer" },
        { "key": "budget", "label": "Budget", "description": "Total budget", "type": "number" }
    ])
    .to_string();

    let out = run_document_extraction(&cfg, &MockDocTransport, &vision, &docs, &schema)
        .await
        .expect("extraction should succeed");

    // Only the image document should invoke Cloudflare vision (not the digital PDF)
    assert_eq!(cf_calls.load(Ordering::SeqCst), 1);

    let parsed: serde_json::Value = serde_json::from_str(&out.extracted_data_json).unwrap();
    assert_eq!(parsed["name"]["value"], "Pune FutureTech Summit 2027");
    assert_eq!(parsed["name"]["source"]["page"], 1);
    assert_eq!(parsed["guestCount"]["needsReview"], true);
    assert_eq!(parsed["budget"]["needsReview"], true);
    assert_eq!(out.token_usage.total_tokens, 250);

    // Provider summary must identify Cloudflare Llama 4 Scout + Groq
    assert!(out
        .document_texts_json
        .iter()
        .any(|s| s.contains("cloudflare_workers_ai") && s.contains("llama-4-scout")));
}

#[tokio::test]
async fn digital_only_docs_skip_cloudflare_vision() {
    let mut cfg = RuntimeConfig::default_for_test();
    cfg.groq_api_key = "test-key".to_string();

    let cf_calls = Arc::new(AtomicUsize::new(0));
    let vision = MockCloudflareVision {
        calls: cf_calls.clone(),
        fail_with_quota: false,
    };

    let docs = vec![DocumentInput {
        filename: "proposal.pdf".to_string(),
        mime_type: "application/pdf".to_string(),
        extracted_text: "Conference Title: Pune FutureTech Summit 2027".to_string(),
        image_data_url: String::new(),
        requires_ocr: false,
    }];

    let schema = json!([
        { "key": "name", "label": "Event Name", "description": "Title", "type": "string" }
    ])
    .to_string();

    let out = run_document_extraction(&cfg, &MockDocTransport, &vision, &docs, &schema)
        .await
        .expect("extraction should succeed");

    assert_eq!(cf_calls.load(Ordering::SeqCst), 0);
    assert_eq!(out.token_usage.total_tokens, 200);
}

#[tokio::test]
async fn cloudflare_quota_exhaustion_warns_without_blocking_text_docs() {
    let mut cfg = RuntimeConfig::default_for_test();
    cfg.groq_api_key = "test-key".to_string();

    let cf_calls = Arc::new(AtomicUsize::new(0));
    let vision = MockCloudflareVision {
        calls: cf_calls.clone(),
        fail_with_quota: true,
    };

    let docs = vec![
        DocumentInput {
            filename: "proposal.pdf".to_string(),
            mime_type: "application/pdf".to_string(),
            extracted_text: "Conference Title: Pune FutureTech Summit 2027".to_string(),
            image_data_url: String::new(),
            requires_ocr: false,
        },
        DocumentInput {
            filename: "flyer.png".to_string(),
            mime_type: "image/png".to_string(),
            extracted_text: String::new(),
            image_data_url: "data:image/png;base64,iVBORw0KGgo=".to_string(),
            requires_ocr: true,
        },
    ];

    let schema = json!([
        { "key": "name", "label": "Event Name", "description": "Title", "type": "string" }
    ])
    .to_string();

    let out = run_document_extraction(&cfg, &MockDocTransport, &vision, &docs, &schema)
        .await
        .expect("text extraction should still succeed");

    // Fail fast: called once, no quota-wasting retries
    assert_eq!(cf_calls.load(Ordering::SeqCst), 1);
    assert!(out
        .warnings
        .iter()
        .any(|w| w.to_lowercase().contains("quota")));
}
