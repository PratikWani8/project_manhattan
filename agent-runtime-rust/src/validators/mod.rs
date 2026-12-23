pub mod budget;
pub mod layout;
pub mod schedule;
pub mod task_graph;

use chrono::{Duration, NaiveDate};

use crate::contracts::{
    BudgetAllocationItem, DeterministicAuditResult, MastermindTask, ScheduleActivity,
    WorkhorseScheduleItem,
};

pub fn build_schedule_activities(
    event_date: &str,
    raw_schedule: &[WorkhorseScheduleItem],
) -> Vec<ScheduleActivity> {
    let date_prefix = event_date.split('T').next().unwrap_or(event_date);
    let base_date = NaiveDate::parse_from_str(date_prefix, "%Y-%m-%d")
        .unwrap_or_else(|_| chrono::Utc::now().date_naive());

    raw_schedule
        .iter()
        .map(|item| {
            let activity_date = base_date + Duration::days(item.day_offset);
            ScheduleActivity {
                id: item.id.clone(),
                title: item.title.clone(),
                description: item.description.clone(),
                date: activity_date.format("%Y-%m-%d").to_string(),
                start_time: item.start_time.clone(),
                end_time: item.end_time.clone(),
                duration_minutes: item.duration_minutes,
                assigned_role: item.assigned_role.clone(),
                priority: item.priority.clone(),
                dependencies: item.dependencies.clone(),
                exclusive_resources: item.exclusive_resources.clone(),
                is_preparation: item.is_preparation,
            }
        })
        .collect()
}

pub fn run_deterministic_audit(
    tasks: &[MastermindTask],
    activities: &[ScheduleActivity],
    budget_allocations: &[BudgetAllocationItem],
    total_budget: f64,
    emergency_reserve_percent: f64,
    event_start_time: &str,
    event_end_time: &str,
) -> DeterministicAuditResult {
    let task_graph_issues = task_graph::validate_task_graph(tasks);
    let schedule_conflicts =
        schedule::validate_schedule(activities, event_start_time, event_end_time);
    let budget_check = budget::validate_budget_allocations(
        budget_allocations,
        total_budget,
        emergency_reserve_percent,
    );

    let passed = task_graph_issues.is_empty()
        && schedule_conflicts.is_empty()
        && budget_check.issues.is_empty();

    DeterministicAuditResult {
        passed,
        schedule_conflicts,
        budget_issues: budget_check.issues,
        task_graph_issues,
        computed_allocated_budget: budget_check.total_allocated,
        computed_total_budget: total_budget,
        computed_emergency_reserve: budget_check.emergency_reserve,
    }
}
