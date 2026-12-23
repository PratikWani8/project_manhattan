use std::sync::Arc;

use serde_json::json;
use uuid::Uuid;

use crate::agents::devils_advocate::{
    run_devils_advocate_agent, DevilsAdvocateEventConstraints, DevilsAdvocateInputPayload,
};
use crate::agents::layout_optimizer::optimize_venue_layout_with_ai;
use crate::agents::mastermind::{run_mastermind_agent, MastermindInputPayload};
use crate::agents::workhorse::{
    run_workhorse_agent, WorkhorseEventConstraints, WorkhorseInputPayload,
};
use crate::config::RuntimeConfig;
use crate::contracts::{EventBrief, LayoutOptimizationResult, TokenUsage, VenueLayout};
use crate::errors::RuntimeError;
use crate::execution::{ExecutionHandle, ExecutionRegistry, OrchestrationRequest};
use crate::groq::{GroqHttpTransport, LlmTransport};
use crate::orchestration::run_orchestration;
use crate::validators::{build_schedule_activities, run_deterministic_audit};

#[derive(Clone)]
pub struct AgentRuntime {
    pub config: Arc<RuntimeConfig>,
    pub transport: Arc<dyn LlmTransport>,
    pub registry: ExecutionRegistry,
}

impl AgentRuntime {
    pub fn new(config: RuntimeConfig) -> Self {
        let transport = Arc::new(GroqHttpTransport::new(config.groq_base_url.clone()));
        Self {
            config: Arc::new(config),
            transport,
            registry: ExecutionRegistry::new(),
        }
    }

    pub fn with_transport(config: RuntimeConfig, transport: Arc<dyn LlmTransport>) -> Self {
        Self {
            config: Arc::new(config),
            transport,
            registry: ExecutionRegistry::new(),
        }
    }

    pub async fn start_execution(
        &self,
        mut req: OrchestrationRequest,
    ) -> Result<Arc<ExecutionHandle>, RuntimeError> {
        if req.event_id.trim().is_empty() {
            return Err(RuntimeError::Validation("event_id is required".into()));
        }
        if req.organizer_id.trim().is_empty() {
            return Err(RuntimeError::Validation("organizer_id is required".into()));
        }
        if req.event_brief.name.trim().is_empty() {
            return Err(RuntimeError::Validation("event_brief.name is required".into()));
        }
        if req.total_budget < 0.0 {
            return Err(RuntimeError::Validation("total_budget must be non-negative".into()));
        }
        if req.execution_id.trim().is_empty() {
            req.execution_id = Uuid::new_v4().to_string();
        }
        if req.run_id.trim().is_empty() {
            req.run_id = ExecutionRegistry::generate_run_id();
        }
        if req.max_correction_cycles == 0 {
            req.max_correction_cycles = self.config.max_correction_cycles;
        }

        let handle = self
            .registry
            .register(
                req.execution_id.clone(),
                req.run_id.clone(),
                req.event_id.clone(),
                req.organizer_id.clone(),
                req.max_correction_cycles,
            )
            .await?;

        handle
            .emit(
                "execution_queued",
                0,
                0,
                json!({
                    "executionId": req.execution_id,
                    "runId": req.run_id,
                    "eventId": req.event_id,
                    "status": "queued",
                })
                .to_string(),
                None,
                None,
                None,
                None,
            )
            .await;

        let config = self.config.clone();
        let transport = self.transport.clone();
        let registry = self.registry.clone();
        let task_handle = handle.clone();

        tokio::spawn(async move {
            run_orchestration(config, transport, registry, task_handle, req).await;
        });

        Ok(handle)
    }

    pub async fn cancel_execution(
        &self,
        execution_id: &str,
        _reason: &str,
    ) -> Result<(bool, crate::state::ExecutionState), RuntimeError> {
        let handle = self
            .registry
            .get(execution_id)
            .await
            .ok_or_else(|| RuntimeError::NotFound(execution_id.to_string()))?;

        let state = handle.snapshot.read().await.state;
        if state.is_terminal() {
            return Ok((false, state));
        }
        handle.cancel_tx.send_replace(true);
        Ok((true, state))
    }

    pub async fn run_simulation(
        &self,
        simulation_name: &str,
        base_event: &EventBrief,
        orig_guests: i32,
        orig_budget: f64,
        mod_guests: i32,
        mod_budget: f64,
        mod_date: &str,
        mod_duration_hours: f64,
        mod_location: &str,
        mod_is_outdoor: bool,
        catering_notes: &str,
        resource_notes: &str,
    ) -> Result<(bool, String, String, String, String, TokenUsage), RuntimeError> {
        let mut total_usage = TokenUsage::default();
        let mut sim_config = (*self.config).clone();
        sim_config.groq_model = self.config.simulation_model().to_string();
        let mut sim_event = base_event.clone();
        sim_event.name = format!("{} (Simulation: {})", base_event.name, simulation_name);
        sim_event.description = format!(
            "{}\nCatering note: {}\nResource note: {}",
            base_event.description, catering_notes, resource_notes
        );
        sim_event.date = mod_date.to_string();
        sim_event.duration_hours = mod_duration_hours;
        sim_event.location = mod_location.to_string();
        sim_event.is_outdoor = mod_is_outdoor;
        sim_event.guest_count = mod_guests;
        sim_event.budget = mod_budget;

        let (mm_out, mm_usage) = run_mastermind_agent(
            &sim_config,
            self.transport.as_ref(),
            &MastermindInputPayload {
                event: sim_event,
                correction_feedback: Vec::new(),
            },
        )
        .await?;
        total_usage.add(&mm_usage);

        let (wh_out, wh_usage) = run_workhorse_agent(
            &sim_config,
            self.transport.as_ref(),
            &WorkhorseInputPayload {
                event_constraints: WorkhorseEventConstraints {
                    name: base_event.name.clone(),
                    category: base_event.category.clone(),
                    date: mod_date.to_string(),
                    start_time: base_event.start_time.clone(),
                    end_time: base_event.end_time.clone(),
                    duration_hours: mod_duration_hours,
                    location: mod_location.to_string(),
                    is_outdoor: mod_is_outdoor,
                    guest_count: mod_guests,
                    total_budget: mod_budget,
                    currency: base_event.currency.clone(),
                    emergency_reserve_percent: base_event.requirements.emergency_reserve_percent,
                    budget_priorities: base_event.requirements.budget_priorities.clone(),
                },
                mastermind_plan: mm_out.clone(),
                correction_feedback: Vec::new(),
            },
        )
        .await?;
        total_usage.add(&wh_usage);

        let activities = build_schedule_activities(mod_date, &wh_out.schedule);
        let det_audit = run_deterministic_audit(
            &mm_out.tasks,
            &activities,
            &wh_out.budget_allocations,
            mod_budget,
            base_event.requirements.emergency_reserve_percent,
            &base_event.start_time,
            &base_event.end_time,
        );

        let (da_out, da_usage) = run_devils_advocate_agent(
            &sim_config,
            self.transport.as_ref(),
            &DevilsAdvocateInputPayload {
                event_constraints: DevilsAdvocateEventConstraints {
                    name: base_event.name.clone(),
                    category: base_event.category.clone(),
                    date: mod_date.to_string(),
                    start_time: base_event.start_time.clone(),
                    end_time: base_event.end_time.clone(),
                    location: mod_location.to_string(),
                    is_outdoor: mod_is_outdoor,
                    guest_count: mod_guests,
                    total_budget: mod_budget,
                    currency: base_event.currency.clone(),
                    emergency_reserve_percent: base_event.requirements.emergency_reserve_percent,
                },
                mastermind_plan: mm_out.clone(),
                workhorse_plan: wh_out.clone(),
                deterministic_audit: det_audit.clone(),
                cycle_number: 1,
            },
        )
        .await?;
        total_usage.add(&da_usage);

        let feasible = det_audit.passed && da_out.validation_status == "approved";
        let verification_status = if feasible {
            "verified"
        } else {
            "requires_manual_review"
        };

        let per_guest_orig = if orig_guests > 0 {
            ((orig_budget / orig_guests as f64) * 100.0).round() / 100.0
        } else {
            0.0
        };
        let per_guest_sim = if mod_guests > 0 {
            ((mod_budget / mod_guests as f64) * 100.0).round() / 100.0
        } else {
            0.0
        };

        let mut warnings: Vec<String> = Vec::new();
        warnings.extend(det_audit.budget_issues);
        warnings.extend(det_audit.schedule_conflicts.into_iter().map(|c| c.reason));
        warnings.extend(da_out.issues.into_iter().map(|i| i.description));

        let generated_plan_json = json!({
            "tasks": mm_out.tasks,
            "schedule": activities,
            "budgetCategories": wh_out.budget_allocations,
            "risks": da_out.risks,
            "verificationStatus": verification_status,
            "auditSummary": da_out.audit_summary,
        })
        .to_string();

        let comparison_json = json!({
            "budgetDelta": mod_budget - orig_budget,
            "guestDelta": mod_guests - orig_guests,
            "perGuestBudgetOriginal": per_guest_orig,
            "perGuestBudgetSimulated": per_guest_sim,
            "feasible": feasible,
            "warnings": warnings,
            "summary": format!(
                "{}: Budget delta {}, Guest delta {}. {}",
                if feasible { "Feasible" } else { "Constrained" },
                mod_budget - orig_budget,
                mod_guests - orig_guests,
                da_out.audit_summary
            ),
        })
        .to_string();

        Ok((
            feasible,
            verification_status.to_string(),
            da_out.audit_summary,
            generated_plan_json,
            comparison_json,
            total_usage,
        ))
    }

    pub async fn optimize_layout(
        &self,
        event_name: &str,
        category: &str,
        guest_count: i32,
        location: &str,
        is_outdoor: bool,
        current_layout: &VenueLayout,
    ) -> Result<(LayoutOptimizationResult, TokenUsage), RuntimeError> {
        optimize_venue_layout_with_ai(
            &self.config,
            self.transport.as_ref(),
            event_name,
            category,
            guest_count,
            location,
            is_outdoor,
            current_layout,
        )
        .await
    }
}
