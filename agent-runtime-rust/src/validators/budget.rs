use std::collections::HashMap;

use crate::contracts::{BudgetAllocationItem, NormalizedBudgetCategory, BUDGET_CATEGORIES};

pub struct BudgetValidationResult {
    pub issues: Vec<String>,
    pub total_allocated: f64,
    pub emergency_reserve: f64,
    pub normalized_categories: Vec<NormalizedBudgetCategory>,
}

fn round2(n: f64) -> f64 {
    (n * 100.0).round() / 100.0
}

pub fn validate_budget_allocations(
    allocations: &[BudgetAllocationItem],
    total_budget: f64,
    emergency_reserve_percent: f64,
) -> BudgetValidationResult {
    let mut issues = Vec::new();
    let mut by_category: HashMap<&str, NormalizedBudgetCategory> = HashMap::new();

    for &cat in &BUDGET_CATEGORIES {
        by_category.insert(
            cat,
            NormalizedBudgetCategory {
                category: cat.to_string(),
                allocated: 0.0,
                estimated: 0.0,
                actual: 0.0,
                price_source: "ai_estimate".to_string(),
                flexible: cat != "Venue" && cat != "Emergency reserve",
                notes: String::new(),
            },
        );
    }

    for item in allocations {
        if item.allocated < 0.0 || item.estimated < 0.0 {
            issues.push(format!(
                "Negative budget value detected in category \"{}\".",
                item.category
            ));
        }
        if !BUDGET_CATEGORIES.contains(&item.category.as_str()) {
            issues.push(format!(
                "Unknown budget category \"{}\" rejected.",
                item.category
            ));
            continue;
        }
        let flexible = if item.category == "Venue" || item.category == "Emergency reserve" {
            false
        } else {
            item.flexible
        };
        if let Some(entry) = by_category.get_mut(item.category.as_str()) {
            entry.allocated = round2(item.allocated);
            entry.estimated = round2(item.estimated);
            entry.actual = 0.0;
            entry.price_source = item.price_source.clone();
            entry.flexible = flexible;
            entry.notes = item.notes.clone();
        }
    }

    let normalized_categories: Vec<NormalizedBudgetCategory> = BUDGET_CATEGORIES
        .iter()
        .filter_map(|&cat| by_category.remove(cat))
        .collect();

    let total_allocated = round2(normalized_categories.iter().map(|c| c.allocated).sum::<f64>());
    let emergency_reserve = normalized_categories
        .iter()
        .find(|c| c.category == "Emergency reserve")
        .map(|c| c.allocated)
        .unwrap_or(0.0);

    if total_allocated > total_budget + 0.01 {
        issues.push(format!(
            "Total allocated budget ({}) exceeds available event budget ({}) by {:.2}.",
            total_allocated,
            total_budget,
            total_allocated - total_budget
        ));
    }

    let expected_min_reserve = (total_budget * (emergency_reserve_percent / 100.0) * 0.5).round();
    if emergency_reserve_percent > 0.0
        && emergency_reserve < expected_min_reserve
        && total_budget > 0.0
    {
        issues.push(format!(
            "Emergency reserve ({}) is significantly below target {}% threshold.",
            emergency_reserve, emergency_reserve_percent
        ));
    }

    BudgetValidationResult {
        issues,
        total_allocated,
        emergency_reserve,
        normalized_categories,
    }
}
