pub mod proto {
    tonic::include_proto!("threeshots.agent.v1");
}

use std::pin::Pin;

use chrono::Utc;
use tokio::sync::mpsc;
use tokio_stream::wrappers::ReceiverStream;
use tokio_stream::Stream;
use tonic::{Request, Response, Status};

use crate::agents::document_extractor::DocumentInput;
use crate::contracts::{EventBrief, EventRequirements, VenueLayout};
use crate::errors::RuntimeError;
use crate::execution::OrchestrationRequest;
use crate::runtime::AgentRuntime;

use proto::agent_runtime_service_server::AgentRuntimeService;

pub struct AgentRuntimeGrpcService {
    runtime: AgentRuntime,
}

impl AgentRuntimeGrpcService {
    pub fn new(runtime: AgentRuntime) -> Self {
        Self { runtime }
    }

    fn check_auth<T>(&self, req: &Request<T>) -> Result<(), Status> {
        if let Some(expected) = &self.runtime.config.internal_token {
            let supplied = req
                .metadata()
                .get("authorization")
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.strip_prefix("Bearer "))
                .map(|s| s.trim());

            if supplied != Some(expected.as_str()) {
                return Err(Status::unauthenticated(
                    "Invalid or missing internal runtime bearer token",
                ));
            }
        }
        Ok(())
    }

    fn convert_event_brief(pb: Option<proto::EventBrief>) -> Result<EventBrief, Status> {
        let b = pb.ok_or_else(|| Status::invalid_argument("event_brief is required"))?;
        let reqs = b.requirements.unwrap_or_default();
        Ok(EventBrief {
            name: b.name,
            category: b.category,
            description: b.description,
            date: b.date,
            duration_hours: b.duration_hours,
            start_time: b.start_time,
            end_time: b.end_time,
            location: b.location,
            is_outdoor: b.is_outdoor,
            guest_count: b.guest_count,
            budget: b.budget,
            currency: if b.currency.is_empty() {
                "INR".to_string()
            } else {
                b.currency
            },
            style: b.style,
            requirements: EventRequirements {
                activities: reqs.activities,
                catering: reqs.catering,
                venue: reqs.venue,
                equipment: reqs.equipment,
                special: reqs.special,
                budget_priorities: reqs.budget_priorities,
                emergency_reserve_percent: if reqs.emergency_reserve_percent < 0.0 {
                    0.0
                } else {
                    reqs.emergency_reserve_percent
                },
            },
        })
    }
}

#[tonic::async_trait]
impl AgentRuntimeService for AgentRuntimeGrpcService {
    async fn start_execution(
        &self,
        request: Request<proto::StartExecutionRequest>,
    ) -> Result<Response<proto::StartExecutionResponse>, Status> {
        self.check_auth(&request)?;
        let inner = request.into_inner();
        let brief = Self::convert_event_brief(inner.event_brief)?;
        let total_budget = if inner.total_budget > 0.0 {
            inner.total_budget
        } else {
            brief.budget
        };

        let orch_req = OrchestrationRequest {
            execution_id: inner.execution_id,
            run_id: inner.run_id,
            event_id: inner.event_id,
            organizer_id: inner.organizer_id,
            event_brief: brief,
            total_budget,
            max_correction_cycles: inner.max_correction_cycles.max(0) as u32,
        };

        let handle = self
            .runtime
            .start_execution(orch_req)
            .await
            .map_err(Status::from)?;

        let snap = handle.snapshot.read().await;
        Ok(Response::new(proto::StartExecutionResponse {
            execution_id: snap.execution_id.clone(),
            run_id: snap.run_id.clone(),
            execution_status: snap.state.to_proto(),
            accepted_at: snap.started_at.clone(),
            message: "Multi-agent orchestration queued".to_string(),
        }))
    }

    async fn get_execution_status(
        &self,
        request: Request<proto::GetExecutionStatusRequest>,
    ) -> Result<Response<proto::ExecutionStatusResponse>, Status> {
        self.check_auth(&request)?;
        let id = request.into_inner().execution_id;
        if id.trim().is_empty() {
            return Err(Status::invalid_argument("execution_id is required"));
        }
        let handle = self
            .runtime
            .registry
            .get(&id)
            .await
            .ok_or_else(|| Status::from(RuntimeError::NotFound(id)))?;
        let snap = handle.snapshot.read().await;
        Ok(Response::new(snap.to_status_response()))
    }

    async fn cancel_execution(
        &self,
        request: Request<proto::CancelExecutionRequest>,
    ) -> Result<Response<proto::CancelExecutionResponse>, Status> {
        self.check_auth(&request)?;
        let inner = request.into_inner();
        if inner.execution_id.trim().is_empty() {
            return Err(Status::invalid_argument("execution_id is required"));
        }
        let (cancelled, state) = self
            .runtime
            .cancel_execution(&inner.execution_id, &inner.reason)
            .await
            .map_err(Status::from)?;

        Ok(Response::new(proto::CancelExecutionResponse {
            execution_id: inner.execution_id,
            cancelled,
            execution_status: state.to_proto(),
            message: if cancelled {
                "Cancellation signal dispatched".to_string()
            } else {
                format!("Execution already in terminal state: {}", state)
            },
        }))
    }

    type StreamExecutionEventsStream =
        Pin<Box<dyn Stream<Item = Result<proto::ExecutionEvent, Status>> + Send>>;

    async fn stream_execution_events(
        &self,
        request: Request<proto::StreamExecutionEventsRequest>,
    ) -> Result<Response<Self::StreamExecutionEventsStream>, Status> {
        self.check_auth(&request)?;
        let execution_id = request.into_inner().execution_id;
        if execution_id.trim().is_empty() {
            return Err(Status::invalid_argument("execution_id is required"));
        }

        let handle = self
            .runtime
            .registry
            .get(&execution_id)
            .await
            .ok_or_else(|| Status::from(RuntimeError::NotFound(execution_id)))?;

        // Subscribe BEFORE reading history so we don't drop events emitted concurrently.
        let mut rx = handle.sender.subscribe();
        let (tx, stream_rx) = mpsc::channel(128);

        let (initial_history, already_terminal) = {
            let snap = handle.snapshot.read().await;
            (snap.history.clone(), snap.state.is_terminal())
        };

        tokio::spawn(async move {
            let mut last_seq = 0u64;
            for ev in initial_history {
                last_seq = last_seq.max(ev.sequence);
                if tx.send(Ok(ev)).await.is_err() {
                    return;
                }
            }
            if already_terminal {
                return;
            }
            loop {
                match rx.recv().await {
                    Ok(ev) => {
                        if ev.sequence <= last_seq {
                            continue;
                        }
                        last_seq = ev.sequence;
                        let is_terminal = matches!(
                            ev.event_type.as_str(),
                            "execution_completed"
                                | "execution_manual_review"
                                | "execution_failed"
                                | "execution_cancelled"
                        );
                        if tx.send(Ok(ev)).await.is_err() {
                            break;
                        }
                        if is_terminal {
                            break;
                        }
                    }
                    Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                }
            }
        });

        Ok(Response::new(Box::pin(ReceiverStream::new(stream_rx))))
    }

    async fn run_simulation(
        &self,
        request: Request<proto::RunSimulationRequest>,
    ) -> Result<Response<proto::RunSimulationResponse>, Status> {
        self.check_auth(&request)?;
        let inner = request.into_inner();
        let base_event = Self::convert_event_brief(inner.base_event)?;
        let orig = inner
            .original_constraints
            .ok_or_else(|| Status::invalid_argument("original_constraints is required"))?;
        let modified = inner
            .modified_constraints
            .ok_or_else(|| Status::invalid_argument("modified_constraints is required"))?;

        let (feasible, verification_status, audit_summary, generated_plan_json, comparison_json, usage) =
            self.runtime
                .run_simulation(
                    &inner.simulation_name,
                    &base_event,
                    orig.guest_count,
                    orig.budget,
                    modified.guest_count,
                    modified.budget,
                    &modified.date,
                    modified.duration_hours,
                    &modified.location,
                    modified.is_outdoor,
                    &modified.catering_notes,
                    &modified.resource_notes,
                )
                .await
                .map_err(Status::from)?;

        Ok(Response::new(proto::RunSimulationResponse {
            feasible,
            verification_status,
            audit_summary,
            generated_plan_json,
            comparison_json,
            total_token_usage: Some(proto::TokenUsage {
                prompt_tokens: usage.prompt_tokens,
                completion_tokens: usage.completion_tokens,
                total_tokens: usage.total_tokens,
            }),
        }))
    }

    async fn optimize_layout(
        &self,
        request: Request<proto::OptimizeLayoutRequest>,
    ) -> Result<Response<proto::OptimizeLayoutResponse>, Status> {
        self.check_auth(&request)?;
        let inner = request.into_inner();
        let current_layout: VenueLayout = serde_json::from_str(&inner.current_layout_json)
            .map_err(|e| Status::invalid_argument(format!("Invalid current_layout_json: {}", e)))?;

        let (result, usage) = self
            .runtime
            .optimize_layout(
                &inner.event_name,
                &inner.category,
                inner.guest_count,
                &inner.location,
                inner.is_outdoor,
                &current_layout,
            )
            .await
            .map_err(Status::from)?;

        let proposed_layout_json = serde_json::to_string(&result.proposed_layout)
            .map_err(|e| Status::internal(format!("Failed to serialize proposed layout: {}", e)))?;

        Ok(Response::new(proto::OptimizeLayoutResponse {
            proposed_layout_json,
            rationale: result.rationale,
            changes: result.changes,
            warnings: result.warnings,
            token_usage: Some(proto::TokenUsage {
                prompt_tokens: usage.prompt_tokens,
                completion_tokens: usage.completion_tokens,
                total_tokens: usage.total_tokens,
            }),
        }))
    }

    async fn extract_document_data(
        &self,
        request: Request<proto::ExtractDocumentDataRequest>,
    ) -> Result<Response<proto::ExtractDocumentDataResponse>, Status> {
        self.check_auth(&request)?;
        let inner = request.into_inner();
        let docs: Vec<DocumentInput> = inner
            .documents
            .into_iter()
            .map(|d| DocumentInput {
                filename: d.filename,
                mime_type: d.mime_type,
                extracted_text: d.extracted_text,
                image_data_url: d.image_data_url,
                requires_ocr: d.requires_ocr,
            })
            .collect();

        let out = self
            .runtime
            .extract_document_data(&docs, &inner.field_schema_json)
            .await
            .map_err(Status::from)?;

        Ok(Response::new(proto::ExtractDocumentDataResponse {
            extracted_data_json: out.extracted_data_json,
            warnings: out.warnings,
            document_texts_json: out.document_texts_json,
            token_usage: Some(proto::TokenUsage {
                prompt_tokens: out.token_usage.prompt_tokens,
                completion_tokens: out.token_usage.completion_tokens,
                total_tokens: out.token_usage.total_tokens,
            }),
        }))
    }

    async fn health(
        &self,
        request: Request<proto::HealthRequest>,
    ) -> Result<Response<proto::HealthResponse>, Status> {
        self.check_auth(&request)?;
        let active = self.runtime.registry.active_count().await;
        Ok(Response::new(proto::HealthResponse {
            status: "ok".to_string(),
            service: "ThreeShots Rust Agent Runtime".to_string(),
            version: env!("CARGO_PKG_VERSION").to_string(),
            ai_configured: self.runtime.config.is_general_key_configured(),
            planning_key_configured: self.runtime.config.is_planning_key_configured(),
            model: self.runtime.config.groq_model.clone(),
            active_executions: active,
            timestamp: Utc::now().to_rfc3339(),
        }))
    }
}
