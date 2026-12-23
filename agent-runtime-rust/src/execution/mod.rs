use std::collections::HashMap;
use std::sync::Arc;

use chrono::Utc;
use tokio::sync::{broadcast, watch, RwLock};
use uuid::Uuid;

use crate::contracts::{EventBrief, TokenUsage};
use crate::errors::RuntimeError;
use crate::grpc::proto;
use crate::state::ExecutionState;

const EVENT_CHANNEL_CAPACITY: usize = 128;

#[derive(Debug, Clone)]
pub struct ExecutionSnapshot {
    pub execution_id: String,
    pub run_id: String,
    pub event_id: String,
    pub organizer_id: String,
    pub state: ExecutionState,
    pub current_agent: String,
    pub progress_percent: i32,
    pub progress_stage: String,
    pub progress_message: String,
    pub correction_cycle: u32,
    pub max_correction_cycles: u32,
    pub verification: Option<proto::VerificationResult>,
    pub generated_plan: Option<proto::GeneratedPlan>,
    pub error: Option<proto::ExecutionError>,
    pub agent_records: Vec<proto::AgentRunRecord>,
    pub total_token_usage: TokenUsage,
    pub started_at: String,
    pub updated_at: String,
    pub completed_at: Option<String>,
    pub history: Vec<proto::ExecutionEvent>,
    next_seq: u64,
}

impl ExecutionSnapshot {
    pub fn new(
        execution_id: String,
        run_id: String,
        event_id: String,
        organizer_id: String,
        max_correction_cycles: u32,
    ) -> Self {
        let now = Utc::now().to_rfc3339();
        Self {
            execution_id,
            run_id,
            event_id,
            organizer_id,
            state: ExecutionState::Queued,
            current_agent: String::new(),
            progress_percent: 0,
            progress_stage: "queued".to_string(),
            progress_message: "Execution queued".to_string(),
            correction_cycle: 0,
            max_correction_cycles,
            verification: None,
            generated_plan: None,
            error: None,
            agent_records: Vec::new(),
            total_token_usage: TokenUsage::default(),
            started_at: now.clone(),
            updated_at: now,
            completed_at: None,
            history: Vec::new(),
            next_seq: 1,
        }
    }

    pub fn next_event(
        &mut self,
        event_type: &str,
        cycle_number: i32,
        retry_count: i32,
        payload_json: String,
        agent_record: Option<proto::AgentRunRecord>,
        verification: Option<proto::VerificationResult>,
        generated_plan: Option<proto::GeneratedPlan>,
        error: Option<proto::ExecutionError>,
    ) -> proto::ExecutionEvent {
        let seq = self.next_seq;
        self.next_seq += 1;
        let now = Utc::now().to_rfc3339();
        self.updated_at = now.clone();

        if let Some(ref rec) = agent_record {
            if let Some(existing) = self
                .agent_records
                .iter_mut()
                .find(|r| r.record_id == rec.record_id)
            {
                *existing = rec.clone();
            } else {
                self.agent_records.push(rec.clone());
            }
        }
        if let Some(ref v) = verification {
            self.verification = Some(v.clone());
        }
        if let Some(ref p) = generated_plan {
            self.generated_plan = Some(p.clone());
        }
        if let Some(ref e) = error {
            self.error = Some(e.clone());
        }
        if self.state.is_terminal() && self.completed_at.is_none() {
            self.completed_at = Some(now.clone());
        }

        let ev = proto::ExecutionEvent {
            sequence: seq,
            execution_id: self.execution_id.clone(),
            run_id: self.run_id.clone(),
            event_id: self.event_id.clone(),
            event_type: event_type.to_string(),
            execution_status: self.state.to_proto(),
            current_agent: self.current_agent.clone(),
            cycle_number,
            retry_count,
            progress: Some(proto::ProgressInfo {
                percent: self.progress_percent,
                stage: self.progress_stage.clone(),
                message: self.progress_message.clone(),
            }),
            payload_json,
            agent_record,
            verification,
            generated_plan,
            error,
            timestamp: now,
        };
        self.history.push(ev.clone());
        ev
    }

    pub fn to_status_response(&self) -> proto::ExecutionStatusResponse {
        proto::ExecutionStatusResponse {
            execution_id: self.execution_id.clone(),
            run_id: self.run_id.clone(),
            event_id: self.event_id.clone(),
            organizer_id: self.organizer_id.clone(),
            execution_status: self.state.to_proto(),
            current_agent: self.current_agent.clone(),
            progress: Some(proto::ProgressInfo {
                percent: self.progress_percent,
                stage: self.progress_stage.clone(),
                message: self.progress_message.clone(),
            }),
            verification: self.verification.clone(),
            correction_cycle: self.correction_cycle as i32,
            max_correction_cycles: self.max_correction_cycles as i32,
            generated_plan: self.generated_plan.clone(),
            error: self.error.clone(),
            agent_records: self.agent_records.clone(),
            total_token_usage: Some(proto::TokenUsage {
                prompt_tokens: self.total_token_usage.prompt_tokens,
                completion_tokens: self.total_token_usage.completion_tokens,
                total_tokens: self.total_token_usage.total_tokens,
            }),
            started_at: self.started_at.clone(),
            updated_at: self.updated_at.clone(),
            completed_at: self.completed_at.clone().unwrap_or_default(),
        }
    }
}

pub struct ExecutionHandle {
    pub snapshot: Arc<RwLock<ExecutionSnapshot>>,
    pub sender: broadcast::Sender<proto::ExecutionEvent>,
    pub cancel_tx: watch::Sender<bool>,
}

impl ExecutionHandle {
    pub fn cancel_rx(&self) -> watch::Receiver<bool> {
        self.cancel_tx.subscribe()
    }

    pub async fn emit(
        &self,
        event_type: &str,
        cycle_number: i32,
        retry_count: i32,
        payload_json: String,
        agent_record: Option<proto::AgentRunRecord>,
        verification: Option<proto::VerificationResult>,
        generated_plan: Option<proto::GeneratedPlan>,
        error: Option<proto::ExecutionError>,
    ) {
        let ev = {
            let mut snap = self.snapshot.write().await;
            snap.next_event(
                event_type,
                cycle_number,
                retry_count,
                payload_json,
                agent_record,
                verification,
                generated_plan,
                error,
            )
        };
        let _ = self.sender.send(ev);
    }
}

#[derive(Clone, Default)]
pub struct ExecutionRegistry {
    by_id: Arc<RwLock<HashMap<String, Arc<ExecutionHandle>>>>,
    active_by_event: Arc<RwLock<HashMap<String, String>>>,
}

impl ExecutionRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn generate_run_id() -> String {
        let id = Uuid::new_v4().simple().to_string();
        format!("run_{}", &id[..12])
    }

    pub async fn register(
        &self,
        execution_id: String,
        run_id: String,
        event_id: String,
        organizer_id: String,
        max_correction_cycles: u32,
    ) -> Result<Arc<ExecutionHandle>, RuntimeError> {
        // Atomic duplicate prevention per event_id
        let mut active = self.active_by_event.write().await;
        if let Some(existing_exec) = active.get(&event_id) {
            return Err(RuntimeError::Conflict(format!(
                "AI planning is already in progress for event {} (execution {})",
                event_id, existing_exec
            )));
        }

        let mut by_id = self.by_id.write().await;
        if by_id.contains_key(&execution_id) {
            return Err(RuntimeError::Conflict(format!(
                "Execution {} already exists",
                execution_id
            )));
        }

        let (sender, _) = broadcast::channel(EVENT_CHANNEL_CAPACITY);
        let (cancel_tx, _) = watch::channel(false);
        let snapshot = Arc::new(RwLock::new(ExecutionSnapshot::new(
            execution_id.clone(),
            run_id,
            event_id.clone(),
            organizer_id,
            max_correction_cycles,
        )));

        let handle = Arc::new(ExecutionHandle {
            snapshot,
            sender,
            cancel_tx,
        });

        active.insert(event_id, execution_id.clone());
        by_id.insert(execution_id, handle.clone());
        Ok(handle)
    }

    pub async fn release_event_lock(&self, event_id: &str, execution_id: &str) {
        let mut active = self.active_by_event.write().await;
        if active.get(event_id).map(|s| s.as_str()) == Some(execution_id) {
            active.remove(event_id);
        }
    }

    pub async fn get(&self, execution_id: &str) -> Option<Arc<ExecutionHandle>> {
        self.by_id.read().await.get(execution_id).cloned()
    }

    pub async fn active_count(&self) -> u32 {
        self.active_by_event.read().await.len() as u32
    }
}

#[derive(Debug, Clone)]
pub struct OrchestrationRequest {
    pub execution_id: String,
    pub run_id: String,
    pub event_id: String,
    pub organizer_id: String,
    pub event_brief: EventBrief,
    pub total_budget: f64,
    pub max_correction_cycles: u32,
}
