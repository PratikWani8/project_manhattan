use serde::{Deserialize, Serialize};

pub const BUDGET_CATEGORIES: [&str; 11] = [
    "Venue",
    "Catering",
    "Decoration",
    "Sound and lighting",
    "Photography",
    "Marketing",
    "Transportation",
    "Staff",
    "Equipment",
    "Miscellaneous",
    "Emergency reserve",
];

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TokenUsage {
    pub prompt_tokens: u64,
    pub completion_tokens: u64,
    pub total_tokens: u64,
}

impl TokenUsage {
    pub fn add(&mut self, other: &TokenUsage) {
        self.prompt_tokens += other.prompt_tokens;
        self.completion_tokens += other.completion_tokens;
        self.total_tokens += other.total_tokens;
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventRequirements {
    #[serde(default)]
    pub activities: Vec<String>,
    #[serde(default)]
    pub catering: String,
    #[serde(default)]
    pub venue: String,
    #[serde(default)]
    pub equipment: Vec<String>,
    #[serde(default)]
    pub special: String,
    #[serde(default)]
    pub budget_priorities: Vec<String>,
    #[serde(default = "default_reserve_percent")]
    pub emergency_reserve_percent: f64,
}

fn default_reserve_percent() -> f64 {
    10.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventBrief {
    pub name: String,
    pub category: String,
    #[serde(default)]
    pub description: String,
    pub date: String,
    pub duration_hours: f64,
    pub start_time: String,
    pub end_time: String,
    pub location: String,
    #[serde(default)]
    pub is_outdoor: bool,
    pub guest_count: i32,
    pub budget: f64,
    pub currency: String,
    #[serde(default)]
    pub style: String,
    #[serde(default)]
    pub requirements: EventRequirements,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MastermindTask {
    pub task_id: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    pub priority: String, // critical | high | medium | low
    pub assigned_role: String,
    pub estimated_duration_minutes: f64,
    #[serde(default)]
    pub deadline_offset_days: f64,
    #[serde(default)]
    pub dependencies: Vec<String>,
    #[serde(default)]
    pub required_resources: Vec<String>,
    #[serde(default)]
    pub completion_criteria: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MastermindOutput {
    pub strategy_summary: String,
    #[serde(default)]
    pub missing_information: Vec<String>,
    #[serde(default)]
    pub execution_phases: Vec<String>,
    pub tasks: Vec<MastermindTask>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkhorseScheduleItem {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub day_offset: i64,
    pub start_time: String,
    pub end_time: String,
    pub duration_minutes: f64,
    #[serde(default = "default_role")]
    pub assigned_role: String,
    #[serde(default = "default_priority")]
    pub priority: String,
    #[serde(default)]
    pub dependencies: Vec<String>,
    #[serde(default)]
    pub exclusive_resources: Vec<String>,
    #[serde(default)]
    pub is_preparation: bool,
}

fn default_role() -> String {
    "Coordinator".to_string()
}

fn default_priority() -> String {
    "medium".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleActivity {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    pub date: String, // YYYY-MM-DD
    pub start_time: String,
    pub end_time: String,
    pub duration_minutes: f64,
    #[serde(default = "default_role")]
    pub assigned_role: String,
    #[serde(default = "default_priority")]
    pub priority: String,
    #[serde(default)]
    pub dependencies: Vec<String>,
    #[serde(default)]
    pub exclusive_resources: Vec<String>,
    #[serde(default)]
    pub is_preparation: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleConflict {
    pub activity_a_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub activity_b_id: Option<String>,
    pub activity_a_title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub activity_b_title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resource: Option<String>,
    pub reason: String,
    pub severity: String, // high | critical
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BudgetAllocationItem {
    pub category: String,
    pub allocated: f64,
    pub estimated: f64,
    #[serde(default = "default_price_source")]
    pub price_source: String,
    #[serde(default = "default_true")]
    pub flexible: bool,
    #[serde(default)]
    pub notes: String,
}

fn default_price_source() -> String {
    "ai_estimate".to_string()
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NormalizedBudgetCategory {
    pub category: String,
    pub allocated: f64,
    pub estimated: f64,
    pub actual: f64,
    pub price_source: String,
    pub flexible: bool,
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourceRequirement {
    pub resource: String,
    pub quantity: String,
    #[serde(default)]
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChecklistItem {
    pub step_id: String,
    #[serde(default)]
    pub task_ref: String,
    pub action: String,
    #[serde(default = "default_role")]
    pub owner_role: String,
    #[serde(default)]
    pub completed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkhorseOutput {
    pub execution_summary: String,
    pub schedule: Vec<WorkhorseScheduleItem>,
    pub budget_allocations: Vec<BudgetAllocationItem>,
    #[serde(default)]
    pub resource_requirements: Vec<ResourceRequirement>,
    #[serde(default)]
    pub checklist: Vec<ChecklistItem>,
    #[serde(default)]
    pub cost_optimizations: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DevilsAdvocateIssue {
    pub severity: String, // low | medium | high | critical
    pub description: String,
    #[serde(default)]
    pub affected_tasks: Vec<String>,
    pub recommended_correction: String,
    pub responsible_agent: String, // mastermind | workhorse
    #[serde(default = "default_true")]
    pub revalidation_required: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DevilsAdvocateRisk {
    pub title: String,
    pub category: String,
    pub description: String,
    pub probability: f64,
    pub impact: f64,
    pub severity: String,
    #[serde(default)]
    pub affected_tasks: Vec<String>,
    pub mitigation: String,
    pub contingency_action: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DevilsAdvocateOutput {
    pub validation_status: String, // approved | changes_requested | rejected
    pub overall_severity: String,  // low | medium | high | critical
    pub audit_summary: String,
    #[serde(default)]
    pub issues: Vec<DevilsAdvocateIssue>,
    #[serde(default)]
    pub risks: Vec<DevilsAdvocateRisk>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeterministicAuditResult {
    pub passed: bool,
    pub schedule_conflicts: Vec<ScheduleConflict>,
    pub budget_issues: Vec<String>,
    pub task_graph_issues: Vec<String>,
    pub computed_allocated_budget: f64,
    pub computed_total_budget: f64,
    pub computed_emergency_reserve: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VenueLayoutElement {
    pub id: String,
    #[serde(rename = "type")]
    pub element_type: String,
    pub label: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub depth: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub capacity: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VenueLayout {
    pub width_meters: f64,
    pub depth_meters: f64,
    pub elements: Vec<VenueLayoutElement>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiLayoutOptimizationOutput {
    pub width_meters: f64,
    pub depth_meters: f64,
    pub elements: Vec<VenueLayoutElement>,
    pub rationale: String,
    pub changes: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutOptimizationResult {
    pub proposed_layout: VenueLayout,
    pub rationale: String,
    pub changes: Vec<String>,
    pub warnings: Vec<String>,
}

/// Strict domain validation matching existing Zod agent output schemas.
pub fn validate_mastermind_output(out: &MastermindOutput) -> Result<(), String> {
    if out.strategy_summary.trim().len() < 5 {
        return Err("strategySummary must be at least 5 characters".into());
    }
    if out.tasks.is_empty() {
        return Err("tasks must contain at least 1 task".into());
    }
    let valid_priorities = ["critical", "high", "medium", "low"];
    for (idx, t) in out.tasks.iter().enumerate() {
        if t.task_id.trim().is_empty() {
            return Err(format!("tasks[{}].taskId must not be empty", idx));
        }
        if t.title.trim().is_empty() {
            return Err(format!("tasks[{}].title must not be empty", idx));
        }
        if !valid_priorities.contains(&t.priority.as_str()) {
            return Err(format!("tasks[{}].priority '{}' is invalid", idx, t.priority));
        }
        if t.assigned_role.trim().is_empty() {
            return Err(format!("tasks[{}].assignedRole must not be empty", idx));
        }
        if t.estimated_duration_minutes < 5.0 {
            return Err(format!(
                "tasks[{}].estimatedDurationMinutes must be >= 5",
                idx
            ));
        }
    }
    Ok(())
}

pub fn validate_workhorse_output(out: &WorkhorseOutput) -> Result<(), String> {
    if out.execution_summary.trim().len() < 5 {
        return Err("executionSummary must be at least 5 characters".into());
    }
    if out.schedule.is_empty() {
        return Err("schedule must contain at least 1 activity".into());
    }
    if out.budget_allocations.is_empty() {
        return Err("budgetAllocations must contain at least 1 entry".into());
    }
    let valid_priorities = ["critical", "high", "medium", "low"];
    let valid_sources = ["user_provided", "verified_external", "ai_estimate"];
    let hhmm = regex::Regex::new(r"^\d{2}:\d{2}$").unwrap();

    for (idx, s) in out.schedule.iter().enumerate() {
        if s.id.trim().is_empty() || s.title.trim().is_empty() {
            return Err(format!("schedule[{}] id and title are required", idx));
        }
        if !hhmm.is_match(&s.start_time) || !hhmm.is_match(&s.end_time) {
            return Err(format!("schedule[{}] times must match HH:mm", idx));
        }
        if s.duration_minutes < 1.0 {
            return Err(format!("schedule[{}].durationMinutes must be >= 1", idx));
        }
        if !valid_priorities.contains(&s.priority.as_str()) {
            return Err(format!("schedule[{}].priority '{}' is invalid", idx, s.priority));
        }
    }

    for (idx, b) in out.budget_allocations.iter().enumerate() {
        if !BUDGET_CATEGORIES.contains(&b.category.as_str()) {
            return Err(format!(
                "budgetAllocations[{}].category '{}' is invalid",
                idx, b.category
            ));
        }
        if b.allocated < 0.0 || b.estimated < 0.0 {
            return Err(format!(
                "budgetAllocations[{}] values must be non-negative",
                idx
            ));
        }
        if !valid_sources.contains(&b.price_source.as_str()) {
            return Err(format!(
                "budgetAllocations[{}].priceSource '{}' is invalid",
                idx, b.price_source
            ));
        }
    }

    for (idx, c) in out.checklist.iter().enumerate() {
        if c.step_id.trim().is_empty() || c.action.trim().is_empty() {
            return Err(format!("checklist[{}] stepId and action are required", idx));
        }
    }

    Ok(())
}

pub fn validate_devils_advocate_output(out: &DevilsAdvocateOutput) -> Result<(), String> {
    let valid_status = ["approved", "changes_requested", "rejected"];
    let valid_severity = ["low", "medium", "high", "critical"];
    let valid_agents = ["mastermind", "workhorse"];
    let valid_risk_cats = [
        "Financial",
        "Scheduling",
        "Vendor",
        "Weather",
        "Guest experience",
        "Logistics",
        "Safety",
        "Resource availability",
    ];

    if !valid_status.contains(&out.validation_status.as_str()) {
        return Err(format!(
            "validationStatus '{}' is invalid",
            out.validation_status
        ));
    }
    if !valid_severity.contains(&out.overall_severity.as_str()) {
        return Err(format!(
            "overallSeverity '{}' is invalid",
            out.overall_severity
        ));
    }
    if out.audit_summary.trim().len() < 5 {
        return Err("auditSummary must be at least 5 characters".into());
    }

    for (idx, i) in out.issues.iter().enumerate() {
        if !valid_severity.contains(&i.severity.as_str()) {
            return Err(format!("issues[{}].severity '{}' is invalid", idx, i.severity));
        }
        if i.description.trim().len() < 3 || i.recommended_correction.trim().len() < 3 {
            return Err(format!(
                "issues[{}] description and recommendedCorrection must be >= 3 chars",
                idx
            ));
        }
        if !valid_agents.contains(&i.responsible_agent.as_str()) {
            return Err(format!(
                "issues[{}].responsibleAgent '{}' is invalid",
                idx, i.responsible_agent
            ));
        }
    }

    for (idx, r) in out.risks.iter().enumerate() {
        if r.title.trim().len() < 2 || r.description.trim().len() < 3 {
            return Err(format!("risks[{}] title/description too short", idx));
        }
        if !valid_risk_cats.contains(&r.category.as_str()) {
            return Err(format!("risks[{}].category '{}' is invalid", idx, r.category));
        }
        if !(1.0..=5.0).contains(&r.probability) || !(1.0..=5.0).contains(&r.impact) {
            return Err(format!(
                "risks[{}] probability and impact must be between 1 and 5",
                idx
            ));
        }
        if !valid_severity.contains(&r.severity.as_str()) {
            return Err(format!("risks[{}].severity '{}' is invalid", idx, r.severity));
        }
        if r.mitigation.trim().len() < 2 || r.contingency_action.trim().len() < 2 {
            return Err(format!(
                "risks[{}] mitigation and contingencyAction must be >= 2 chars",
                idx
            ));
        }
    }

    Ok(())
}

pub fn validate_ai_layout_output(out: &AiLayoutOptimizationOutput) -> Result<(), String> {
    if !(5.0..=300.0).contains(&out.width_meters) || !(5.0..=300.0).contains(&out.depth_meters) {
        return Err("widthMeters and depthMeters must be in [5, 300]".into());
    }
    if out.elements.is_empty() || out.elements.len() > 60 {
        return Err("elements must contain between 1 and 60 items".into());
    }
    let valid_types = [
        "stage",
        "seating",
        "entrance",
        "exit",
        "emergency_exit",
        "food_counter",
        "equipment",
    ];
    for (idx, el) in out.elements.iter().enumerate() {
        if el.id.trim().is_empty() || el.label.trim().is_empty() {
            return Err(format!("elements[{}] id and label are required", idx));
        }
        if !valid_types.contains(&el.element_type.as_str()) {
            return Err(format!("elements[{}].type '{}' is invalid", idx, el.element_type));
        }
        if el.width < 0.5 || el.depth < 0.5 {
            return Err(format!("elements[{}] width and depth must be >= 0.5", idx));
        }
    }
    if out.rationale.trim().len() < 5 {
        return Err("rationale must be >= 5 chars".into());
    }
    if out.changes.is_empty() {
        return Err("changes must contain at least 1 item".into());
    }
    Ok(())
}
