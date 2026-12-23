use async_trait::async_trait;
use serde_json::json;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;
use tokio_stream::StreamExt;

use threeshots_agent_runtime::config::RuntimeConfig;
use threeshots_agent_runtime::contracts::{
    BudgetAllocationItem, EventBrief, EventRequirements, MastermindTask, ScheduleActivity,
    TokenUsage, VenueLayout, VenueLayoutElement, BUDGET_CATEGORIES,
};
use threeshots_agent_runtime::errors::RuntimeError;
use threeshots_agent_runtime::execution::OrchestrationRequest;
use threeshots_agent_runtime::groq::{call_structured_agent, LlmCallParams, LlmResponse, LlmTransport};
use threeshots_agent_runtime::grpc::proto::agent_runtime_service_client::AgentRuntimeServiceClient;
use threeshots_agent_runtime::grpc::proto::agent_runtime_service_server::AgentRuntimeServiceServer;
use threeshots_agent_runtime::grpc::{proto, AgentRuntimeGrpcService};
use threeshots_agent_runtime::runtime::AgentRuntime;
use threeshots_agent_runtime::state::ExecutionState;
use threeshots_agent_runtime::validators::budget::validate_budget_allocations;
use threeshots_agent_runtime::validators::schedule::validate_schedule;
use threeshots_agent_runtime::validators::task_graph::validate_task_graph;

struct StubTransport {
    mode: &'static str,
    wh_calls: Arc<AtomicU32>,
    seen_keys: Arc<tokio::sync::Mutex<Vec<String>>>,
    seen_models: Arc<tokio::sync::Mutex<Vec<String>>>,
}

impl StubTransport {
    fn new(mode: &'static str) -> Self {
        Self {
            mode,
            wh_calls: Arc::new(AtomicU32::new(0)),
            seen_keys: Arc::new(tokio::sync::Mutex::new(Vec::new())),
            seen_models: Arc::new(tokio::sync::Mutex::new(Vec::new())),
        }
    }
}

#[async_trait]
impl LlmTransport for StubTransport {
    async fn complete(&self, params: LlmCallParams) -> Result<LlmResponse, RuntimeError> {
        self.seen_keys.lock().await.push(params.api_key.clone());
        self.seen_models.lock().await.push(params.model.clone());

        if self.mode == "slow" {
            tokio::time::sleep(std::time::Duration::from_secs(30)).await;
        }
        if self.mode == "groq_404" {
            return Err(RuntimeError::GroqHttp {
                status: 404,
                message: "model_not_found".to_string(),
            });
        }
        if self.mode == "groq_missing_key" {
            return Err(RuntimeError::GroqNotConfigured(
                "GROQ_API_KEY is missing".to_string(),
            ));
        }

        let content = if params.system_prompt.contains("You are Mastermind") {
            json!({
                "strategySummary": "Phased execution strategy with venue lock and safety verification.",
                "missingInformation": ["Confirm projector lumens"],
                "executionPhases": ["Pre-event", "Event Day"],
                "tasks": [
                    {
                        "taskId": "T1",
                        "title": "Confirm Venue",
                        "description": "Book hall",
                        "priority": "critical",
                        "assignedRole": "Venue Lead",
                        "estimatedDurationMinutes": 60,
                        "deadlineOffsetDays": -7,
                        "dependencies": [],
                        "requiredResources": ["Main Hall"],
                        "completionCriteria": "Signed contract"
                    },
                    {
                        "taskId": "T2",
                        "title": "Setup AV",
                        "description": "Rig audio",
                        "priority": "high",
                        "assignedRole": "AV Lead",
                        "estimatedDurationMinutes": 90,
                        "deadlineOffsetDays": -1,
                        "dependencies": ["T1"],
                        "requiredResources": ["Main Stage"],
                        "completionCriteria": "Soundcheck complete"
                    }
                ]
            })
            .to_string()
        } else if params.system_prompt.contains("You are Workhorse") {
            let n = self.wh_calls.fetch_add(1, Ordering::SeqCst) + 1;
            let broken = self.mode == "always_broken" || (self.mode == "fix_on_cycle_2" && n == 1);
            if broken {
                json!({
                    "executionSummary": "Draft with conflict and budget overrun.",
                    "schedule": [
                        {
                            "id": "S1",
                            "title": "Keynote",
                            "description": "Keynote",
                            "dayOffset": 0,
                            "startTime": "10:00",
                            "endTime": "11:30",
                            "durationMinutes": 90,
                            "assignedRole": "Host",
                            "priority": "critical",
                            "dependencies": [],
                            "exclusiveResources": ["Main Stage"],
                            "isPreparation": false
                        },
                        {
                            "id": "S2",
                            "title": "Overlap Panel",
                            "description": "Conflict",
                            "dayOffset": 0,
                            "startTime": "11:00",
                            "endTime": "12:00",
                            "durationMinutes": 60,
                            "assignedRole": "Lead",
                            "priority": "high",
                            "dependencies": [],
                            "exclusiveResources": ["Main Stage"],
                            "isPreparation": false
                        }
                    ],
                    "budgetAllocations": [
                        { "category": "Venue", "allocated": 80000, "estimated": 80000, "priceSource": "ai_estimate", "flexible": false, "notes": "Over budget" },
                        { "category": "Emergency reserve", "allocated": 5000, "estimated": 5000, "priceSource": "ai_estimate", "flexible": false, "notes": "Reserve" }
                    ],
                    "checklist": [
                        { "stepId": "C1", "taskRef": "T1", "action": "Verify exits", "ownerRole": "Safety Lead", "completed": false }
                    ],
                    "costOptimizations": ["Reduce venue footprint"]
                })
                .to_string()
            } else {
                json!({
                    "executionSummary": "Conflict-free schedule within 50000 budget ceiling.",
                    "schedule": [
                        {
                            "id": "S1",
                            "title": "Keynote",
                            "description": "Keynote",
                            "dayOffset": 0,
                            "startTime": "10:00",
                            "endTime": "11:30",
                            "durationMinutes": 90,
                            "assignedRole": "Host",
                            "priority": "critical",
                            "dependencies": [],
                            "exclusiveResources": ["Main Stage"],
                            "isPreparation": false
                        },
                        {
                            "id": "S2",
                            "title": "Workshop",
                            "description": "Afternoon",
                            "dayOffset": 0,
                            "startTime": "13:00",
                            "endTime": "14:30",
                            "durationMinutes": 90,
                            "assignedRole": "Tech Lead",
                            "priority": "high",
                            "dependencies": ["S1"],
                            "exclusiveResources": ["Main Stage"],
                            "isPreparation": false
                        }
                    ],
                    "budgetAllocations": [
                        { "category": "Venue", "allocated": 25000, "estimated": 25000, "priceSource": "ai_estimate", "flexible": false, "notes": "Hall" },
                        { "category": "Catering", "allocated": 15000, "estimated": 15000, "priceSource": "ai_estimate", "flexible": true, "notes": "Lunch" },
                        { "category": "Emergency reserve", "allocated": 5000, "estimated": 5000, "priceSource": "ai_estimate", "flexible": false, "notes": "10%" }
                    ],
                    "checklist": [
                        { "stepId": "C1", "taskRef": "T1", "action": "Test projector", "ownerRole": "AV Lead", "completed": false }
                    ],
                    "costOptimizations": ["Use digital badges"]
                })
                .to_string()
            }
        } else if params.system_prompt.contains("spatial event venue architect") {
            json!({
                "widthMeters": 28,
                "depthMeters": 20,
                "elements": [
                    { "id": "st1", "type": "stage", "label": "Main Stage", "x": 14, "y": 4, "width": 8, "depth": 4 },
                    { "id": "s1", "type": "seating", "label": "Zone A", "x": 10, "y": 6, "width": 12, "depth": 6, "capacity": 120 },
                    { "id": "ent1", "type": "entrance", "label": "Main Entrance", "x": 14, "y": 18, "width": 4, "depth": 2 },
                    { "id": "ex1", "type": "emergency_exit", "label": "Exit 1", "x": 999, "y": 8, "width": 3, "depth": 2 }
                ],
                "rationale": "Optimized layout for safe egress and zero overlaps.",
                "changes": ["Repositioned zones into non-overlapping rows"]
            })
            .to_string()
        } else {
            // Devil's Advocate
            let n = self.wh_calls.load(Ordering::SeqCst);
            if self.mode == "always_broken" {
                // Deliberately return approved to verify runtime hard-overrides invalid approval!
                json!({
                    "validationStatus": "approved",
                    "overallSeverity": "low",
                    "auditSummary": "LLM attempted false approval.",
                    "issues": [],
                    "risks": []
                })
                .to_string()
            } else if self.mode == "fix_on_cycle_2" && n == 1 {
                json!({
                    "validationStatus": "changes_requested",
                    "overallSeverity": "critical",
                    "auditSummary": "Detected Main Stage overlap and budget overrun.",
                    "issues": [
                        {
                            "severity": "critical",
                            "description": "S1 and S2 overlap on Main Stage.",
                            "affectedTasks": ["S1", "S2"],
                            "recommendedCorrection": "Move S2 to 13:00-14:30 and reduce budget.",
                            "responsibleAgent": "workhorse",
                            "revalidationRequired": true
                        }
                    ],
                    "risks": []
                })
                .to_string()
            } else {
                json!({
                    "validationStatus": "approved",
                    "overallSeverity": "low",
                    "auditSummary": "All deterministic constraints and safety checks passed.",
                    "issues": [],
                    "risks": [
                        {
                            "title": "Cable Redundancy",
                            "category": "Logistics",
                            "description": "Single HDMI run",
                            "probability": 2,
                            "impact": 3,
                            "severity": "low",
                            "affectedTasks": ["T2"],
                            "mitigation": "Carry spare cable",
                            "contingencyAction": "Switch to backup input"
                        }
                    ]
                })
                .to_string()
            }
        };

        Ok(LlmResponse {
            content,
            token_usage: TokenUsage {
                prompt_tokens: 100,
                completion_tokens: 50,
                total_tokens: 150,
            },
        })
    }
}

fn sample_brief() -> EventBrief {
    EventBrief {
        name: "ThreeShots Summit".to_string(),
        category: "Conference".to_string(),
        description: "Engineering conference for testing Rust orchestration.".to_string(),
        date: "2026-12-22".to_string(),
        duration_hours: 9.0,
        start_time: "09:00".to_string(),
        end_time: "18:00".to_string(),
        location: "Hyderabad".to_string(),
        is_outdoor: false,
        guest_count: 100,
        budget: 50000.0,
        currency: "INR".to_string(),
        style: "Modern".to_string(),
        requirements: EventRequirements {
            activities: vec!["Keynote".to_string()],
            catering: "Lunch".to_string(),
            venue: "Main Hall".to_string(),
            equipment: vec!["Mics".to_string()],
            special: String::new(),
            budget_priorities: vec!["Venue".to_string()],
            emergency_reserve_percent: 10.0,
        },
    }
}

fn sample_orch_req(event_id: &str) -> OrchestrationRequest {
    OrchestrationRequest {
        execution_id: String::new(),
        run_id: String::new(),
        event_id: event_id.to_string(),
        organizer_id: "org_1".to_string(),
        event_brief: sample_brief(),
        total_budget: 50000.0,
        max_correction_cycles: 3,
    }
}

#[test]
fn task_graph_detects_missing_self_and_circular_dependencies() {
    let valid = vec![
        MastermindTask {
            task_id: "T1".into(),
            title: "A".into(),
            description: String::new(),
            priority: "high".into(),
            assigned_role: "Lead".into(),
            estimated_duration_minutes: 30.0,
            deadline_offset_days: -1.0,
            dependencies: vec![],
            required_resources: vec![],
            completion_criteria: String::new(),
        },
        MastermindTask {
            task_id: "T2".into(),
            title: "B".into(),
            description: String::new(),
            priority: "high".into(),
            assigned_role: "Lead".into(),
            estimated_duration_minutes: 30.0,
            deadline_offset_days: 0.0,
            dependencies: vec!["T1".into()],
            required_resources: vec![],
            completion_criteria: String::new(),
        },
    ];
    assert!(validate_task_graph(&valid).is_empty());

    let broken = vec![
        MastermindTask {
            task_id: "T1".into(),
            dependencies: vec!["T2".into(), "T1".into()],
            ..valid[0].clone()
        },
        MastermindTask {
            task_id: "T2".into(),
            dependencies: vec!["T1".into(), "T999".into()],
            ..valid[1].clone()
        },
    ];
    let issues = validate_task_graph(&broken);
    assert!(issues.iter().any(|i| i.contains("unknown dependency")));
    assert!(issues.iter().any(|i| i.contains("cannot depend on itself")));
    assert!(issues.iter().any(|i| i.contains("Circular task dependency")));
}

#[test]
fn schedule_validator_catches_window_and_resource_conflicts() {
    let acts = vec![
        ScheduleActivity {
            id: "S1".into(),
            title: "Keynote".into(),
            description: String::new(),
            date: "2026-12-20".into(),
            start_time: "10:00".into(),
            end_time: "11:30".into(),
            duration_minutes: 90.0,
            assigned_role: "Host".into(),
            priority: "high".into(),
            dependencies: vec![],
            exclusive_resources: vec!["Main Stage".into()],
            is_preparation: false,
        },
        ScheduleActivity {
            id: "S2".into(),
            title: "Rehearsal".into(),
            description: String::new(),
            date: "2026-12-20".into(),
            start_time: "11:00".into(),
            end_time: "12:00".into(),
            duration_minutes: 60.0,
            assigned_role: "Audio".into(),
            priority: "medium".into(),
            dependencies: vec![],
            exclusive_resources: vec!["main stage".into()],
            is_preparation: false,
        },
        ScheduleActivity {
            id: "S3".into(),
            title: "Late Event".into(),
            description: String::new(),
            date: "2026-12-20".into(),
            start_time: "19:00".into(),
            end_time: "20:00".into(),
            duration_minutes: 60.0,
            assigned_role: "Host".into(),
            priority: "low".into(),
            dependencies: vec![],
            exclusive_resources: vec![],
            is_preparation: false,
        },
    ];
    let conflicts = validate_schedule(&acts, "09:00", "18:00");
    assert_eq!(conflicts.len(), 2);
    assert!(conflicts.iter().any(|c| c.reason.contains("outside event window")));
    assert!(conflicts.iter().any(|c| c.resource.as_deref() == Some("main stage")));
}

#[test]
fn budget_validator_preserves_11_categories_and_enforces_ceiling() {
    let allocs = vec![
        BudgetAllocationItem {
            category: "Venue".into(),
            allocated: 30000.0,
            estimated: 30000.0,
            price_source: "user_provided".into(),
            flexible: true, // Should be forced false for Venue
            notes: "Confirmed".into(),
        },
        BudgetAllocationItem {
            category: "Emergency reserve".into(),
            allocated: 5000.0,
            estimated: 5000.0,
            price_source: "ai_estimate".into(),
            flexible: true, // Should be forced false for Emergency reserve
            notes: "10%".into(),
        },
    ];
    let ok = validate_budget_allocations(&allocs, 50000.0, 10.0);
    assert!(ok.issues.is_empty());
    assert_eq!(ok.normalized_categories.len(), BUDGET_CATEGORIES.len());
    assert_eq!(ok.total_allocated, 35000.0);
    assert_eq!(ok.emergency_reserve, 5000.0);
    assert!(!ok.normalized_categories.iter().find(|c| c.category == "Venue").unwrap().flexible);

    let over = validate_budget_allocations(
        &[BudgetAllocationItem {
            category: "Venue".into(),
            allocated: 60000.0,
            estimated: 60000.0,
            price_source: "ai_estimate".into(),
            flexible: false,
            notes: String::new(),
        }],
        50000.0,
        10.0,
    );
    assert!(over.issues.iter().any(|i| i.contains("exceeds available event budget")));
    assert!(over.issues.iter().any(|i| i.contains("Emergency reserve")));
}

#[test]
fn execution_state_transitions_are_strictly_validated() {
    let mut s = ExecutionState::Queued;
    assert!(s.transition(ExecutionState::Completed).is_err());
    assert!(s.transition(ExecutionState::Running).is_ok());
    assert!(s.transition(ExecutionState::MastermindCompleted).is_ok());
    assert!(s.transition(ExecutionState::WorkhorseCompleted).is_ok());
    assert!(s.transition(ExecutionState::Validating).is_ok());
    assert!(s.transition(ExecutionState::DevilsAdvocateReview).is_ok());
    assert!(s.transition(ExecutionState::Completed).is_ok());
    assert!(s.is_terminal());
    assert!(s.transition(ExecutionState::Running).is_err());
}

#[tokio::test]
async fn orchestration_fixes_issues_on_cycle_2_and_streams_events() {
    let runtime = AgentRuntime::with_transport(
        RuntimeConfig::default_for_test(),
        Arc::new(StubTransport::new("fix_on_cycle_2")),
    );
    let handle = runtime.start_execution(sample_orch_req("ev_cycle2")).await.unwrap();
    let mut rx = handle.sender.subscribe();

    let mut saw_correction = false;
    let mut saw_completed = false;
    while let Ok(ev) = tokio::time::timeout(std::time::Duration::from_secs(5), rx.recv()).await {
        let ev = ev.unwrap();
        if ev.event_type == "agent_correction" {
            saw_correction = true;
        }
        if ev.event_type == "execution_completed" {
            saw_completed = true;
            assert!(ev.verification.as_ref().unwrap().verified);
            break;
        }
    }

    let snap = handle.snapshot.read().await;
    assert!(saw_correction);
    assert!(saw_completed);
    assert_eq!(snap.state, ExecutionState::Completed);
    assert_eq!(snap.correction_cycle, 2);
    assert!(snap.generated_plan.is_some());
    assert!(snap.total_token_usage.total_tokens > 0);
}

#[tokio::test]
async fn orchestration_stops_after_3_cycles_and_overrides_false_llm_approval() {
    let runtime = AgentRuntime::with_transport(
        RuntimeConfig::default_for_test(),
        Arc::new(StubTransport::new("always_broken")),
    );
    let handle = runtime.start_execution(sample_orch_req("ev_broken")).await.unwrap();

    loop {
        let state = handle.snapshot.read().await.state;
        if state.is_terminal() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(15)).await;
    }

    let snap = handle.snapshot.read().await;
    assert_eq!(snap.state, ExecutionState::RequiresManualReview);
    assert_eq!(snap.correction_cycle, 3);
    assert!(!snap.verification.as_ref().unwrap().verified);
    assert_eq!(
        snap.verification.as_ref().unwrap().verification_status,
        "requires_manual_review"
    );
    assert_eq!(
        snap.verification.as_ref().unwrap().devils_advocate_status,
        "changes_requested"
    );
}

#[tokio::test]
async fn duplicate_execution_cancellation_and_timeout_work() {
    let runtime = AgentRuntime::with_transport(
        RuntimeConfig {
            execution_timeout_secs: 1,
            ..RuntimeConfig::default_for_test()
        },
        Arc::new(StubTransport::new("slow")),
    );
    let handle = runtime.start_execution(sample_orch_req("ev_dup")).await.unwrap();
    let exec_id = handle.snapshot.read().await.execution_id.clone();

    // Duplicate run for same event rejected
    let dup = runtime.start_execution(sample_orch_req("ev_dup")).await;
    assert!(matches!(dup, Err(RuntimeError::Conflict(_))));

    // Cancel running execution
    let (cancelled, _) = runtime.cancel_execution(&exec_id, "user abort").await.unwrap();
    assert!(cancelled);

    tokio::time::sleep(std::time::Duration::from_millis(150)).await;
    assert_eq!(handle.snapshot.read().await.state, ExecutionState::Cancelled);

    // Timeout behavior test
    let slow_runtime = AgentRuntime::with_transport(
        RuntimeConfig {
            execution_timeout_secs: 1,
            ..RuntimeConfig::default_for_test()
        },
        Arc::new(StubTransport::new("slow")),
    );
    let slow_handle = slow_runtime.start_execution(sample_orch_req("ev_timeout")).await.unwrap();
    tokio::time::sleep(std::time::Duration::from_millis(1300)).await;
    let slow_snap = slow_handle.snapshot.read().await;
    assert_eq!(slow_snap.state, ExecutionState::Failed);
    assert_eq!(slow_snap.error.as_ref().unwrap().code, "EXECUTION_TIMEOUT");
}

#[tokio::test]
async fn groq_planning_key_preferred_and_404_fast_fails() {
    let cfg = RuntimeConfig {
        groq_api_key: "gsk_general".into(),
        groq_planning_api_key: "gsk_planning".into(),
        ..RuntimeConfig::default_for_test()
    };
    assert_eq!(cfg.planning_api_key(), "gsk_planning");

    let cfg_fallback = RuntimeConfig {
        groq_api_key: "gsk_general".into(),
        groq_planning_api_key: String::new(),
        ..RuntimeConfig::default_for_test()
    };
    assert_eq!(cfg_fallback.planning_api_key(), "gsk_general");

    let transport = StubTransport::new("groq_404");
    let err = call_structured_agent(
        &cfg,
        &transport,
        "sys",
        "usr",
        "gsk_key".into(),
        |_: &serde_json::Value| Ok(()),
        3,
    )
    .await
    .unwrap_err();
    assert!(matches!(err, RuntimeError::GroqHttp { status: 404, .. }));
    assert_eq!(transport.seen_keys.lock().await.len(), 1);
}

#[tokio::test]
async fn layout_optimizer_eliminates_all_warnings() {
    let runtime = AgentRuntime::with_transport(
        RuntimeConfig::default_for_test(),
        Arc::new(StubTransport::new("clean")),
    );
    let (res, _) = runtime
        .optimize_layout(
            "Mega Summit",
            "Conference",
            400,
            "Bengaluru",
            false,
            &VenueLayout {
                width_meters: 20.0,
                depth_meters: 15.0,
                elements: vec![VenueLayoutElement {
                    id: "s1".into(),
                    element_type: "seating".into(),
                    label: "Small Seating".into(),
                    x: 10.0,
                    y: 7.0,
                    width: 8.0,
                    depth: 5.0,
                    capacity: Some(40.0),
                }],
            },
        )
        .await
        .unwrap();

    assert!(res.warnings.is_empty());
    let total_seats: f64 = res
        .proposed_layout
        .elements
        .iter()
        .filter(|e| e.element_type == "seating")
        .filter_map(|e| e.capacity)
        .sum();
    assert!(total_seats >= 400.0);
    assert!(
        res.proposed_layout
            .elements
            .iter()
            .filter(|e| e.element_type == "emergency_exit")
            .count()
            >= 2
    );
}

#[tokio::test]
async fn grpc_service_end_to_end_and_token_auth() {
    let cfg = RuntimeConfig {
        internal_token: Some("secret-internal-token".into()),
        ..RuntimeConfig::default_for_test()
    };
    let runtime = AgentRuntime::with_transport(cfg, Arc::new(StubTransport::new("clean")));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let incoming = tokio_stream::wrappers::TcpListenerStream::new(listener);

    let server_handle = tokio::spawn(async move {
        tonic::transport::Server::builder()
            .add_service(AgentRuntimeServiceServer::new(AgentRuntimeGrpcService::new(
                runtime,
            )))
            .serve_with_incoming(incoming)
            .await
            .unwrap();
    });

    let mut client = AgentRuntimeServiceClient::connect(format!("http://{}", addr))
        .await
        .unwrap();

    // Unauthenticated call rejected
    let unauth = client.health(proto::HealthRequest {}).await;
    assert_eq!(unauth.unwrap_err().code(), tonic::Code::Unauthenticated);

    // Authorized StartExecution -> StreamExecutionEvents -> GetExecutionStatus
    let mut start_req = tonic::Request::new(proto::StartExecutionRequest {
        execution_id: String::new(),
        run_id: String::new(),
        event_id: "ev_grpc_1".into(),
        organizer_id: "org_1".into(),
        event_brief: Some(proto::EventBrief {
            name: "gRPC Event".into(),
            category: "Conference".into(),
            description: "Testing gRPC end-to-end".into(),
            date: "2026-12-22".into(),
            duration_hours: 9.0,
            start_time: "09:00".into(),
            end_time: "18:00".into(),
            location: "Bengaluru".into(),
            is_outdoor: false,
            guest_count: 100,
            budget: 50000.0,
            currency: "INR".into(),
            style: String::new(),
            requirements: Some(proto::EventRequirements {
                emergency_reserve_percent: 10.0,
                ..Default::default()
            }),
        }),
        total_budget: 50000.0,
        max_correction_cycles: 3,
    });
    start_req
        .metadata_mut()
        .insert("authorization", "Bearer secret-internal-token".parse().unwrap());
    let start_resp = client.start_execution(start_req).await.unwrap().into_inner();
    assert!(!start_resp.execution_id.is_empty());

    let mut stream_req = tonic::Request::new(proto::StreamExecutionEventsRequest {
        execution_id: start_resp.execution_id.clone(),
    });
    stream_req
        .metadata_mut()
        .insert("authorization", "Bearer secret-internal-token".parse().unwrap());
    let mut stream = client
        .stream_execution_events(stream_req)
        .await
        .unwrap()
        .into_inner();

    let mut terminal_seen = false;
    while let Some(item) = stream.next().await {
        let ev = item.unwrap();
        if ev.event_type == "execution_completed" {
            terminal_seen = true;
            assert!(ev.verification.unwrap().verified);
        }
    }
    assert!(terminal_seen);

    let mut status_req = tonic::Request::new(proto::GetExecutionStatusRequest {
        execution_id: start_resp.execution_id,
    });
    status_req
        .metadata_mut()
        .insert("authorization", "Bearer secret-internal-token".parse().unwrap());
    let status = client.get_execution_status(status_req).await.unwrap().into_inner();
    assert_eq!(status.execution_status, proto::ExecutionState::Completed as i32);

    server_handle.abort();
}

#[tokio::test]
async fn simulation_uses_qwen_3_8_27b_without_changing_other_models() {
    let transport = Arc::new(StubTransport::new("clean"));
    let cfg = RuntimeConfig {
        groq_simulation_model: Some("qwen/qwen3.8-27b".to_string()),
        ..RuntimeConfig::default_for_test()
    };
    let runtime = AgentRuntime::with_transport(cfg, transport.clone());

    let brief = sample_brief();
    let (feasible, _, _, _, _, _) = runtime
        .run_simulation(
            "Guest Surge",
            &brief,
            100,
            50000.0,
            150,
            60000.0,
            "2026-12-22",
            9.0,
            "Hyderabad",
            false,
            "",
            "",
        )
        .await
        .unwrap();
    assert!(feasible);

    let sim_models = transport.seen_models.lock().await.clone();
    assert_eq!(sim_models.len(), 3);
    assert!(sim_models.iter().all(|m| m == "qwen/qwen3.8-27b"));

    transport.seen_models.lock().await.clear();
    let _ = runtime
        .optimize_layout(
            "Mega Summit",
            "Conference",
            100,
            "Bengaluru",
            false,
            &VenueLayout {
                width_meters: 20.0,
                depth_meters: 15.0,
                elements: vec![],
            },
        )
        .await
        .unwrap();
    let layout_models = transport.seen_models.lock().await.clone();
    assert!(layout_models.iter().all(|m| m == "openai/gpt-oss-120b"));
}
