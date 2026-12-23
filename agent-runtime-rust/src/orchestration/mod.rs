use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::Utc;
use serde_json::json;
use tokio::sync::watch;
use tracing::{error, info, warn};
use uuid::Uuid;

use crate::agents::devils_advocate::{
    run_devils_advocate_agent, DevilsAdvocateEventConstraints, DevilsAdvocateInputPayload,
};
use crate::agents::mastermind::{run_mastermind_agent, MastermindInputPayload};
use crate::agents::workhorse::{
    run_workhorse_agent, WorkhorseEventConstraints, WorkhorseInputPayload,
};
use crate::config::RuntimeConfig;
use crate::contracts::{
    ChecklistItem, DevilsAdvocateIssue, DevilsAdvocateOutput, MastermindOutput, TokenUsage,
    WorkhorseOutput,
};
use crate::errors::RuntimeError;
use crate::execution::{ExecutionHandle, ExecutionRegistry, OrchestrationRequest};
use crate::groq::LlmTransport;
use crate::grpc::proto;
use crate::observability::redact_secrets;
use crate::state::ExecutionState;
use crate::validators::budget::validate_budget_allocations;
use crate::validators::task_graph::validate_task_graph;
use crate::validators::{build_schedule_activities, run_deterministic_audit};

fn check_cancelled(cancel_rx: &watch::Receiver<bool>) -> Result<(), RuntimeError> {
    if *cancel_rx.borrow() {
        return Err(RuntimeError::Cancelled("Cancelled by caller".to_string()));
    }
    Ok(())
}

async fn wait_for_cancel(cancel_rx: &mut watch::Receiver<bool>) {
    loop {
        if *cancel_rx.borrow_and_update() {
            return;
        }
        if cancel_rx.changed().await.is_err() {
            std::future::pending::<()>().await;
        }
    }
}

fn to_proto_usage(u: &TokenUsage) -> proto::TokenUsage {
    proto::TokenUsage {
        prompt_tokens: u.prompt_tokens,
        completion_tokens: u.completion_tokens,
        total_tokens: u.total_tokens,
    }
}

pub async fn run_orchestration(
    config: Arc<RuntimeConfig>,
    transport: Arc<dyn LlmTransport>,
    registry: ExecutionRegistry,
    handle: Arc<ExecutionHandle>,
    req: OrchestrationRequest,
) {
    let mut cancel_rx = handle.cancel_rx();
    let timeout_secs = config.execution_timeout_secs;

    let result = tokio::time::timeout(
        Duration::from_secs(timeout_secs),
        execute_workflow(&config, transport.as_ref(), &handle, &req, &mut cancel_rx),
    )
    .await;

    match result {
        Ok(Ok(())) => {}
        Ok(Err(RuntimeError::Cancelled(reason))) => {
            warn!(execution_id = %req.execution_id, %reason, "Execution cancelled");
            {
                let mut snap = handle.snapshot.write().await;
                if !snap.state.is_terminal() {
                    let _ = snap.state.transition(ExecutionState::Cancelled);
                }
                snap.progress_stage = "cancelled".to_string();
                snap.progress_message = reason.clone();
            }
            handle
                .emit(
                    "execution_cancelled",
                    req.max_correction_cycles as i32,
                    0,
                    json!({ "executionId": req.execution_id, "reason": reason }).to_string(),
                    None,
                    None,
                    None,
                    Some(proto::ExecutionError {
                        code: "CANCELLED".to_string(),
                        message: reason,
                        agent_type: String::new(),
                    }),
                )
                .await;
        }
        Ok(Err(err)) => {
            let safe_msg = redact_secrets(&err.to_string());
            let code = err.code().to_string();
            error!(execution_id = %req.execution_id, code = %code, error = %safe_msg, "Execution failed");
            let current_agent = {
                let mut snap = handle.snapshot.write().await;
                if !snap.state.is_terminal() {
                    let _ = snap.state.transition(ExecutionState::Failed);
                }
                snap.progress_stage = "failed".to_string();
                snap.progress_message = safe_msg.clone();
                snap.current_agent.clone()
            };
            handle
                .emit(
                    "execution_failed",
                    0,
                    0,
                    json!({ "executionId": req.execution_id, "error": safe_msg, "code": code }).to_string(),
                    None,
                    Some(proto::VerificationResult {
                        verified: false,
                        verification_status: "failed".to_string(),
                        verification_summary: safe_msg.clone(),
                        deterministic_passed: false,
                        deterministic_audit_json: String::new(),
                        devils_advocate_status: String::new(),
                    }),
                    None,
                    Some(proto::ExecutionError {
                        code,
                        message: safe_msg,
                        agent_type: current_agent,
                    }),
                )
                .await;
        }
        Err(_) => {
            let msg = format!("Execution timed out after {}s", timeout_secs);
            error!(execution_id = %req.execution_id, "{}", msg);
            {
                let mut snap = handle.snapshot.write().await;
                if !snap.state.is_terminal() {
                    let _ = snap.state.transition(ExecutionState::Failed);
                }
                snap.progress_stage = "timeout".to_string();
                snap.progress_message = msg.clone();
            }
            handle
                .emit(
                    "execution_failed",
                    0,
                    0,
                    json!({ "executionId": req.execution_id, "error": msg, "code": "EXECUTION_TIMEOUT" }).to_string(),
                    None,
                    None,
                    None,
                    Some(proto::ExecutionError {
                        code: "EXECUTION_TIMEOUT".to_string(),
                        message: msg,
                        agent_type: String::new(),
                    }),
                )
                .await;
        }
    }

    registry
        .release_event_lock(&req.event_id, &req.execution_id)
        .await;
}

async fn execute_workflow(
    config: &RuntimeConfig,
    transport: &dyn LlmTransport,
    handle: &Arc<ExecutionHandle>,
    req: &OrchestrationRequest,
    cancel_rx: &mut watch::Receiver<bool>,
) -> Result<(), RuntimeError> {
    let max_cycles = if req.max_correction_cycles > 0 {
        req.max_correction_cycles.min(10)
    } else {
        config.max_correction_cycles
    };

    check_cancelled(cancel_rx)?;

    // Transition queued -> running
    {
        let mut snap = handle.snapshot.write().await;
        snap.state.transition(ExecutionState::Running)?;
        snap.progress_percent = 5;
        snap.progress_stage = "starting".to_string();
        snap.progress_message = format!("Starting multi-agent planning run {}", req.run_id);
    }

    info!(execution_id = %req.execution_id, event_id = %req.event_id, run_id = %req.run_id, max_cycles, "Orchestration started");

    let mut mastermind_output: Option<MastermindOutput> = None;
    let mut workhorse_output: Option<WorkhorseOutput> = None;
    let mut devils_output: Option<DevilsAdvocateOutput> = None;
    let mut last_record_id = String::new();
    let mut needs_mastermind = true;
    let mut mastermind_feedback: Vec<String> = Vec::new();
    let mut workhorse_feedback: Vec<String> = Vec::new();
    let mut verified = false;
    let mut cycles_executed = 0u32;
    let mut final_audit_json = String::new();
    let mut final_deterministic_passed = false;

    for cycle in 1..=max_cycles {
        check_cancelled(cancel_rx)?;
        cycles_executed = cycle;
        let retry_count = (cycle - 1) as i32;

        // ===== STAGE 1: MASTERMIND =====
        if needs_mastermind || mastermind_output.is_none() {
            let mm_input = MastermindInputPayload {
                event: req.event_brief.clone(),
                correction_feedback: mastermind_feedback.clone(),
            };
            let mm_record_id = Uuid::new_v4().to_string();
            let mm_input_json = serde_json::to_string(&mm_input).unwrap_or_default();

            {
                let mut snap = handle.snapshot.write().await;
                if snap.state != ExecutionState::Running {
                    snap.state.transition(ExecutionState::Running)?;
                }
                snap.current_agent = "mastermind".to_string();
                snap.correction_cycle = cycle;
                snap.progress_percent = (10 + (cycle - 1) * 20).min(85) as i32;
                snap.progress_stage = "mastermind_thinking".to_string();
                snap.progress_message = format!("Mastermind generating task DAG (cycle {})", cycle);
            }

            let mm_start_record = proto::AgentRunRecord {
                record_id: mm_record_id.clone(),
                agent_type: "mastermind".to_string(),
                status: "thinking".to_string(),
                cycle_number: cycle as i32,
                retry_count,
                duration_ms: 0,
                input_json: mm_input_json.clone(),
                output_json: String::new(),
                validation_findings_json: String::new(),
                error_message: String::new(),
                parent_record_id: last_record_id.clone(),
                timestamp: Utc::now().to_rfc3339(),
                token_usage: None,
            };

            handle
                .emit(
                    "agent_started",
                    cycle as i32,
                    retry_count,
                    json!({
                        "executionId": mm_record_id,
                        "runId": req.run_id,
                        "agentType": "mastermind",
                        "status": "thinking",
                        "cycleNumber": cycle,
                        "retryCount": retry_count,
                        "timestamp": mm_start_record.timestamp,
                    })
                    .to_string(),
                    Some(mm_start_record.clone()),
                    None,
                    None,
                    None,
                )
                .await;

            handle
                .emit(
                    "agent_thinking",
                    cycle as i32,
                    retry_count,
                    json!({
                        "executionId": mm_record_id,
                        "agentType": "mastermind",
                        "status": "thinking",
                        "cycleNumber": cycle,
                    })
                    .to_string(),
                    None,
                    None,
                    None,
                    None,
                )
                .await;

            let started = Instant::now();
            let mm_res = tokio::select! {
                r = run_mastermind_agent(config, transport, &mm_input) => r,
                _ = wait_for_cancel(cancel_rx) => {
                    return Err(RuntimeError::Cancelled("Cancelled during Mastermind execution".into()));
                }
            };
            let duration_ms = started.elapsed().as_millis() as u64;

            match mm_res {
                Ok((out, usage)) => {
                    let task_graph_issues = validate_task_graph(&out.tasks);
                    let findings_json = json!({ "taskGraphIssues": task_graph_issues }).to_string();
                    let out_json = serde_json::to_string(&out).unwrap_or_default();

                    {
                        let mut snap = handle.snapshot.write().await;
                        snap.total_token_usage.add(&usage);
                        snap.state.transition(ExecutionState::MastermindCompleted)?;
                        snap.progress_percent = (25 + (cycle - 1) * 20).min(88) as i32;
                        snap.progress_stage = "mastermind_completed".to_string();
                        snap.progress_message = format!("Mastermind generated {} tasks", out.tasks.len());
                    }

                    let rec = proto::AgentRunRecord {
                        record_id: mm_record_id.clone(),
                        agent_type: "mastermind".to_string(),
                        status: "completed".to_string(),
                        cycle_number: cycle as i32,
                        retry_count,
                        duration_ms,
                        input_json: mm_input_json,
                        output_json: out_json,
                        validation_findings_json: findings_json,
                        error_message: String::new(),
                        parent_record_id: last_record_id.clone(),
                        timestamp: Utc::now().to_rfc3339(),
                        token_usage: Some(to_proto_usage(&usage)),
                    };
                    last_record_id = mm_record_id.clone();

                    handle
                        .emit(
                            "agent_completed",
                            cycle as i32,
                            retry_count,
                            json!({
                                "executionId": mm_record_id,
                                "agentType": "mastermind",
                                "status": "completed",
                                "durationMs": duration_ms,
                                "cycleNumber": cycle,
                                "summary": out.strategy_summary,
                            })
                            .to_string(),
                            Some(rec),
                            None,
                            None,
                            None,
                        )
                        .await;

                    mastermind_output = Some(out);

                    if !task_graph_issues.is_empty() {
                        mastermind_feedback = task_graph_issues.clone();
                        handle
                            .emit(
                                "agent_correction",
                                cycle as i32,
                                retry_count,
                                json!({
                                    "from": "deterministic_validator",
                                    "to": "mastermind",
                                    "reasons": task_graph_issues,
                                    "cycleNumber": cycle,
                                })
                                .to_string(),
                                None,
                                None,
                                None,
                                None,
                            )
                            .await;

                        if cycle < max_cycles {
                            let mut snap = handle.snapshot.write().await;
                            snap.state.transition(ExecutionState::CorrectionRequired)?;
                            needs_mastermind = true;
                            continue;
                        }
                    }
                    needs_mastermind = false;
                }
                Err(err) => {
                    let err_msg = redact_secrets(&err.to_string());
                    let failed_rec = proto::AgentRunRecord {
                        record_id: mm_record_id.clone(),
                        agent_type: "mastermind".to_string(),
                        status: "failed".to_string(),
                        cycle_number: cycle as i32,
                        retry_count,
                        duration_ms,
                        input_json: mm_input_json,
                        output_json: String::new(),
                        validation_findings_json: String::new(),
                        error_message: err_msg.clone(),
                        parent_record_id: last_record_id.clone(),
                        timestamp: Utc::now().to_rfc3339(),
                        token_usage: None,
                    };
                    handle
                        .emit(
                            "agent_failed",
                            cycle as i32,
                            retry_count,
                            json!({
                                "executionId": mm_record_id,
                                "agentType": "mastermind",
                                "error": err_msg,
                            })
                            .to_string(),
                            Some(failed_rec),
                            None,
                            None,
                            Some(proto::ExecutionError {
                                code: err.code().to_string(),
                                message: err_msg,
                                agent_type: "mastermind".to_string(),
                            }),
                        )
                        .await;
                    return Err(err);
                }
            }
        }

        check_cancelled(cancel_rx)?;

        let mm_plan = mastermind_output.as_ref().unwrap().clone();

        // ===== STAGE 2: WORKHORSE =====
        let wh_input = WorkhorseInputPayload {
            event_constraints: WorkhorseEventConstraints {
                name: req.event_brief.name.clone(),
                category: req.event_brief.category.clone(),
                date: req.event_brief.date.clone(),
                start_time: req.event_brief.start_time.clone(),
                end_time: req.event_brief.end_time.clone(),
                duration_hours: req.event_brief.duration_hours,
                location: req.event_brief.location.clone(),
                is_outdoor: req.event_brief.is_outdoor,
                guest_count: req.event_brief.guest_count,
                total_budget: req.total_budget,
                currency: req.event_brief.currency.clone(),
                emergency_reserve_percent: req.event_brief.requirements.emergency_reserve_percent,
                budget_priorities: req.event_brief.requirements.budget_priorities.clone(),
            },
            mastermind_plan: mm_plan.clone(),
            correction_feedback: workhorse_feedback.clone(),
        };

        let wh_record_id = Uuid::new_v4().to_string();
        let wh_input_json = serde_json::to_string(&wh_input).unwrap_or_default();

        {
            let mut snap = handle.snapshot.write().await;
            snap.current_agent = "workhorse".to_string();
            snap.correction_cycle = cycle;
            snap.progress_percent = (35 + (cycle - 1) * 18).min(90) as i32;
            snap.progress_stage = "workhorse_executing".to_string();
            snap.progress_message = format!("Workhorse building schedule & budget (cycle {})", cycle);
        }

        let wh_start_rec = proto::AgentRunRecord {
            record_id: wh_record_id.clone(),
            agent_type: "workhorse".to_string(),
            status: "executing".to_string(),
            cycle_number: cycle as i32,
            retry_count,
            duration_ms: 0,
            input_json: wh_input_json.clone(),
            output_json: String::new(),
            validation_findings_json: String::new(),
            error_message: String::new(),
            parent_record_id: last_record_id.clone(),
            timestamp: Utc::now().to_rfc3339(),
            token_usage: None,
        };

        handle
            .emit(
                "agent_started",
                cycle as i32,
                retry_count,
                json!({
                    "executionId": wh_record_id,
                    "runId": req.run_id,
                    "agentType": "workhorse",
                    "status": "executing",
                    "cycleNumber": cycle,
                    "retryCount": retry_count,
                    "timestamp": wh_start_rec.timestamp,
                })
                .to_string(),
                Some(wh_start_rec),
                None,
                None,
                None,
            )
            .await;

        let wh_started = Instant::now();
        let wh_res = tokio::select! {
            r = run_workhorse_agent(config, transport, &wh_input) => r,
            _ = wait_for_cancel(cancel_rx) => {
                return Err(RuntimeError::Cancelled("Cancelled during Workhorse execution".into()));
            }
        };
        let wh_duration_ms = wh_started.elapsed().as_millis() as u64;

        let wh_plan = match wh_res {
            Ok((out, usage)) => {
                let out_json = serde_json::to_string(&out).unwrap_or_default();
                {
                    let mut snap = handle.snapshot.write().await;
                    snap.total_token_usage.add(&usage);
                    snap.state.transition(ExecutionState::WorkhorseCompleted)?;
                    snap.progress_percent = (55 + (cycle - 1) * 15).min(92) as i32;
                    snap.progress_stage = "workhorse_completed".to_string();
                    snap.progress_message = format!("Workhorse generated {} activities", out.schedule.len());
                }
                let rec = proto::AgentRunRecord {
                    record_id: wh_record_id.clone(),
                    agent_type: "workhorse".to_string(),
                    status: "completed".to_string(),
                    cycle_number: cycle as i32,
                    retry_count,
                    duration_ms: wh_duration_ms,
                    input_json: wh_input_json,
                    output_json: out_json,
                    validation_findings_json: String::new(),
                    error_message: String::new(),
                    parent_record_id: last_record_id.clone(),
                    timestamp: Utc::now().to_rfc3339(),
                    token_usage: Some(to_proto_usage(&usage)),
                };
                last_record_id = wh_record_id.clone();

                handle
                    .emit(
                        "agent_completed",
                        cycle as i32,
                        retry_count,
                        json!({
                            "executionId": wh_record_id,
                            "agentType": "workhorse",
                            "status": "completed",
                            "durationMs": wh_duration_ms,
                            "cycleNumber": cycle,
                            "summary": out.execution_summary,
                        })
                        .to_string(),
                        Some(rec),
                        None,
                        None,
                        None,
                    )
                    .await;

                workhorse_output = Some(out.clone());
                out
            }
            Err(err) => {
                let err_msg = redact_secrets(&err.to_string());
                let failed_rec = proto::AgentRunRecord {
                    record_id: wh_record_id.clone(),
                    agent_type: "workhorse".to_string(),
                    status: "failed".to_string(),
                    cycle_number: cycle as i32,
                    retry_count,
                    duration_ms: wh_duration_ms,
                    input_json: wh_input_json,
                    output_json: String::new(),
                    validation_findings_json: String::new(),
                    error_message: err_msg.clone(),
                    parent_record_id: last_record_id.clone(),
                    timestamp: Utc::now().to_rfc3339(),
                    token_usage: None,
                };
                handle
                    .emit(
                        "agent_failed",
                        cycle as i32,
                        retry_count,
                        json!({
                            "executionId": wh_record_id,
                            "agentType": "workhorse",
                            "error": err_msg,
                        })
                        .to_string(),
                        Some(failed_rec),
                        None,
                        None,
                        Some(proto::ExecutionError {
                            code: err.code().to_string(),
                            message: err_msg,
                            agent_type: "workhorse".to_string(),
                        }),
                    )
                    .await;
                return Err(err);
            }
        };

        check_cancelled(cancel_rx)?;

        // ===== STAGE 3: DETERMINISTIC VALIDATION ENGINE =====
        {
            let mut snap = handle.snapshot.write().await;
            snap.state.transition(ExecutionState::Validating)?;
            snap.progress_percent = (68 + (cycle - 1) * 10).min(94) as i32;
            snap.progress_stage = "validating".to_string();
            snap.progress_message = "Running deterministic task graph, schedule & budget checks".to_string();
        }

        let activities = build_schedule_activities(&req.event_brief.date, &wh_plan.schedule);
        let deterministic_audit = run_deterministic_audit(
            &mm_plan.tasks,
            &activities,
            &wh_plan.budget_allocations,
            req.total_budget,
            req.event_brief.requirements.emergency_reserve_percent,
            &req.event_brief.start_time,
            &req.event_brief.end_time,
        );
        final_audit_json = serde_json::to_string(&deterministic_audit).unwrap_or_default();
        final_deterministic_passed = deterministic_audit.passed;

        handle
            .emit(
                "validation_completed",
                cycle as i32,
                retry_count,
                final_audit_json.clone(),
                None,
                None,
                None,
                None,
            )
            .await;

        // ===== STAGE 4: DEVIL'S ADVOCATE =====
        let da_input = DevilsAdvocateInputPayload {
            event_constraints: DevilsAdvocateEventConstraints {
                name: req.event_brief.name.clone(),
                category: req.event_brief.category.clone(),
                date: req.event_brief.date.clone(),
                start_time: req.event_brief.start_time.clone(),
                end_time: req.event_brief.end_time.clone(),
                location: req.event_brief.location.clone(),
                is_outdoor: req.event_brief.is_outdoor,
                guest_count: req.event_brief.guest_count,
                total_budget: req.total_budget,
                currency: req.event_brief.currency.clone(),
                emergency_reserve_percent: req.event_brief.requirements.emergency_reserve_percent,
            },
            mastermind_plan: mm_plan.clone(),
            workhorse_plan: wh_plan.clone(),
            deterministic_audit: deterministic_audit.clone(),
            cycle_number: cycle,
        };

        let da_record_id = Uuid::new_v4().to_string();
        let da_input_json = serde_json::to_string(&da_input).unwrap_or_default();

        {
            let mut snap = handle.snapshot.write().await;
            snap.state.transition(ExecutionState::DevilsAdvocateReview)?;
            snap.current_agent = "devils_advocate".to_string();
            snap.progress_percent = (78 + (cycle - 1) * 7).min(96) as i32;
            snap.progress_stage = "devils_advocate_review".to_string();
            snap.progress_message = format!("Devil's Advocate auditing plan (cycle {})", cycle);
        }

        let da_start_rec = proto::AgentRunRecord {
            record_id: da_record_id.clone(),
            agent_type: "devils_advocate".to_string(),
            status: "reviewing".to_string(),
            cycle_number: cycle as i32,
            retry_count,
            duration_ms: 0,
            input_json: da_input_json.clone(),
            output_json: String::new(),
            validation_findings_json: final_audit_json.clone(),
            error_message: String::new(),
            parent_record_id: last_record_id.clone(),
            timestamp: Utc::now().to_rfc3339(),
            token_usage: None,
        };

        handle
            .emit(
                "agent_started",
                cycle as i32,
                retry_count,
                json!({
                    "executionId": da_record_id,
                    "runId": req.run_id,
                    "agentType": "devils_advocate",
                    "status": "reviewing",
                    "cycleNumber": cycle,
                    "retryCount": retry_count,
                    "timestamp": da_start_rec.timestamp,
                })
                .to_string(),
                Some(da_start_rec),
                None,
                None,
                None,
            )
            .await;

        handle
            .emit(
                "agent_review",
                cycle as i32,
                retry_count,
                json!({
                    "executionId": da_record_id,
                    "agentType": "devils_advocate",
                    "status": "reviewing",
                    "cycleNumber": cycle,
                })
                .to_string(),
                None,
                None,
                None,
                None,
            )
            .await;

        let da_started = Instant::now();
        let da_res = tokio::select! {
            r = run_devils_advocate_agent(config, transport, &da_input) => r,
            _ = wait_for_cancel(cancel_rx) => {
                return Err(RuntimeError::Cancelled("Cancelled during Devil's Advocate review".into()));
            }
        };
        let da_duration_ms = da_started.elapsed().as_millis() as u64;

        let da_plan = match da_res {
            Ok((mut out, usage)) => {
                // Hard override: NEVER allow LLM to approve a plan that failed deterministic checks!
                if !deterministic_audit.passed && out.validation_status == "approved" {
                    out.validation_status = "changes_requested".to_string();
                    out.overall_severity = "high".to_string();

                    let mut det_msgs: Vec<String> = Vec::new();
                    det_msgs.extend(deterministic_audit.task_graph_issues.iter().cloned());
                    det_msgs.extend(deterministic_audit.budget_issues.iter().cloned());
                    det_msgs.extend(
                        deterministic_audit
                            .schedule_conflicts
                            .iter()
                            .map(|c| c.reason.clone()),
                    );

                    let responsible = if !deterministic_audit.task_graph_issues.is_empty() {
                        "mastermind"
                    } else {
                        "workhorse"
                    };

                    for msg in det_msgs {
                        out.issues.push(DevilsAdvocateIssue {
                            severity: "high".to_string(),
                            description: msg.clone(),
                            affected_tasks: Vec::new(),
                            recommended_correction: format!(
                                "Resolve deterministic constraint violation: {}",
                                msg
                            ),
                            responsible_agent: responsible.to_string(),
                            revalidation_required: true,
                        });
                    }
                }

                let out_json = serde_json::to_string(&out).unwrap_or_default();
                {
                    let mut snap = handle.snapshot.write().await;
                    snap.total_token_usage.add(&usage);
                }

                let rec = proto::AgentRunRecord {
                    record_id: da_record_id.clone(),
                    agent_type: "devils_advocate".to_string(),
                    status: "completed".to_string(),
                    cycle_number: cycle as i32,
                    retry_count,
                    duration_ms: da_duration_ms,
                    input_json: da_input_json,
                    output_json: out_json,
                    validation_findings_json: final_audit_json.clone(),
                    error_message: String::new(),
                    parent_record_id: last_record_id.clone(),
                    timestamp: Utc::now().to_rfc3339(),
                    token_usage: Some(to_proto_usage(&usage)),
                };
                last_record_id = da_record_id.clone();

                handle
                    .emit(
                        "agent_completed",
                        cycle as i32,
                        retry_count,
                        json!({
                            "executionId": da_record_id,
                            "agentType": "devils_advocate",
                            "status": "completed",
                            "durationMs": da_duration_ms,
                            "cycleNumber": cycle,
                            "validationStatus": out.validation_status,
                            "summary": out.audit_summary,
                        })
                        .to_string(),
                        Some(rec),
                        None,
                        None,
                        None,
                    )
                    .await;

                devils_output = Some(out.clone());
                out
            }
            Err(err) => {
                let err_msg = redact_secrets(&err.to_string());
                let failed_rec = proto::AgentRunRecord {
                    record_id: da_record_id.clone(),
                    agent_type: "devils_advocate".to_string(),
                    status: "failed".to_string(),
                    cycle_number: cycle as i32,
                    retry_count,
                    duration_ms: da_duration_ms,
                    input_json: da_input_json,
                    output_json: String::new(),
                    validation_findings_json: final_audit_json.clone(),
                    error_message: err_msg.clone(),
                    parent_record_id: last_record_id.clone(),
                    timestamp: Utc::now().to_rfc3339(),
                    token_usage: None,
                };
                handle
                    .emit(
                        "agent_failed",
                        cycle as i32,
                        retry_count,
                        json!({
                            "executionId": da_record_id,
                            "agentType": "devils_advocate",
                            "error": err_msg,
                        })
                        .to_string(),
                        Some(failed_rec),
                        None,
                        None,
                        Some(proto::ExecutionError {
                            code: err.code().to_string(),
                            message: err_msg,
                            agent_type: "devils_advocate".to_string(),
                        }),
                    )
                    .await;
                return Err(err);
            }
        };

        if deterministic_audit.passed && da_plan.validation_status == "approved" {
            verified = true;
            break;
        }

        if cycle < max_cycles {
            let mut mm_corrections: Vec<String> = deterministic_audit.task_graph_issues.clone();
            let mut wh_corrections: Vec<String> = deterministic_audit.budget_issues.clone();
            wh_corrections.extend(
                deterministic_audit
                    .schedule_conflicts
                    .iter()
                    .map(|c| c.reason.clone()),
            );

            for issue in &da_plan.issues {
                let text = format!(
                    "[{}] {} -> Fix: {}",
                    issue.severity.to_uppercase(),
                    issue.description,
                    issue.recommended_correction
                );
                if issue.responsible_agent == "mastermind" {
                    mm_corrections.push(text);
                } else {
                    wh_corrections.push(text);
                }
            }

            needs_mastermind = !mm_corrections.is_empty();
            mastermind_feedback = mm_corrections.clone();
            workhorse_feedback = if !wh_corrections.is_empty() {
                wh_corrections.clone()
            } else {
                vec![da_plan.audit_summary.clone()]
            };

            let target = if needs_mastermind {
                "mastermind"
            } else {
                "workhorse"
            };
            let reasons = if needs_mastermind {
                &mm_corrections
            } else {
                &workhorse_feedback
            };

            {
                let mut snap = handle.snapshot.write().await;
                snap.state.transition(ExecutionState::CorrectionRequired)?;
                snap.progress_stage = "correction_required".to_string();
                snap.progress_message = format!("Cycle {} requested revisions from {}", cycle, target);
            }

            handle
                .emit(
                    "agent_correction",
                    cycle as i32,
                    retry_count,
                    json!({
                        "from": "devils_advocate",
                        "to": target,
                        "reasons": reasons,
                        "cycleNumber": cycle,
                        "nextCycle": cycle + 1,
                    })
                    .to_string(),
                    None,
                    None,
                    None,
                    None,
                )
                .await;
        }
    }

    // Build final normalized plan payload
    let generated_plan = if let (Some(mm), Some(wh)) = (&mastermind_output, &workhorse_output) {
        let final_activities = build_schedule_activities(&req.event_brief.date, &wh.schedule);
        let budget_calc = validate_budget_allocations(
            &wh.budget_allocations,
            req.total_budget,
            req.event_brief.requirements.emergency_reserve_percent,
        );
        let checklist: Vec<ChecklistItem> = if !wh.checklist.is_empty() {
            wh.checklist.clone()
        } else {
            mm.tasks
                .iter()
                .enumerate()
                .map(|(i, t)| ChecklistItem {
                    step_id: format!("C{}", i + 1),
                    task_ref: t.task_id.clone(),
                    action: if t.completion_criteria.is_empty() {
                        t.title.clone()
                    } else {
                        t.completion_criteria.clone()
                    },
                    owner_role: t.assigned_role.clone(),
                    completed: false,
                })
                .collect()
        };

        Some(proto::GeneratedPlan {
            mastermind_output_json: serde_json::to_string(mm).unwrap_or_default(),
            workhorse_output_json: serde_json::to_string(wh).unwrap_or_default(),
            devils_output_json: devils_output
                .as_ref()
                .and_then(|d| serde_json::to_string(d).ok())
                .unwrap_or_default(),
            schedule_activities_json: serde_json::to_string(&final_activities).unwrap_or_default(),
            normalized_budget_categories_json: serde_json::to_string(
                &budget_calc.normalized_categories,
            )
            .unwrap_or_default(),
            execution_checklist_json: serde_json::to_string(&checklist).unwrap_or_default(),
            total_allocated_budget: budget_calc.total_allocated,
            emergency_reserve: budget_calc.emergency_reserve,
        })
    } else {
        None
    };

    let verification_status = if verified {
        "verified"
    } else {
        "requires_manual_review"
    };
    let summary = if verified {
        format!(
            "Verified by Devil's Advocate and deterministic backend checks in {} cycle(s).",
            cycles_executed
        )
    } else {
        let audit_summary = devils_output
            .as_ref()
            .map(|d| d.audit_summary.as_str())
            .unwrap_or("Unresolved issues remain.");
        format!(
            "Completed {} correction cycle(s) without passing all audit checks. Manual review required: {}",
            cycles_executed, audit_summary
        )
    };

    let verification = proto::VerificationResult {
        verified,
        verification_status: verification_status.to_string(),
        verification_summary: summary.clone(),
        deterministic_passed: final_deterministic_passed,
        deterministic_audit_json: final_audit_json,
        devils_advocate_status: devils_output
            .as_ref()
            .map(|d| d.validation_status.clone())
            .unwrap_or_default(),
    };

    let final_state = if verified {
        ExecutionState::Completed
    } else {
        ExecutionState::RequiresManualReview
    };
    let event_type = if verified {
        "execution_completed"
    } else {
        "execution_manual_review"
    };

    {
        let mut snap = handle.snapshot.write().await;
        snap.state.transition(final_state)?;
        snap.correction_cycle = cycles_executed;
        snap.progress_percent = 100;
        snap.progress_stage = final_state.as_str().to_string();
        snap.progress_message = summary.clone();
    }

    handle
        .emit(
            event_type,
            cycles_executed as i32,
            (cycles_executed.saturating_sub(1)) as i32,
            json!({
                "executionId": req.execution_id,
                "runId": req.run_id,
                "eventId": req.event_id,
                "verified": verified,
                "verificationStatus": verification_status,
                "verificationSummary": summary,
                "cyclesExecuted": cycles_executed,
            })
            .to_string(),
            None,
            Some(verification),
            generated_plan,
            None,
        )
        .await;

    info!(
        execution_id = %req.execution_id,
        event_id = %req.event_id,
        verified,
        cycles_executed,
        "Orchestration finished"
    );

    Ok(())
}
