use std::collections::{HashMap, HashSet};

use crate::contracts::MastermindTask;

#[derive(Clone, Copy, PartialEq, Eq)]
enum VisitState {
    Unvisited,
    Visiting,
    Visited,
}

/// Validates task dependency graph:
/// - Rejects unknown/missing dependencies
/// - Rejects self-dependencies
/// - Detects circular dependencies via 3-color DFS
pub fn validate_task_graph(tasks: &[MastermindTask]) -> Vec<String> {
    let mut issues = Vec::new();
    let task_ids: HashSet<&str> = tasks.iter().map(|t| t.task_id.as_str()).collect();

    for task in tasks {
        for dep in &task.dependencies {
            if !task_ids.contains(dep.as_str()) {
                issues.push(format!(
                    "Task \"{}\" references unknown dependency \"{}\".",
                    task.task_id, dep
                ));
            }
            if dep == &task.task_id {
                issues.push(format!(
                    "Task \"{}\" cannot depend on itself.",
                    task.task_id
                ));
            }
        }
    }

    // 3-color DFS cycle detection
    let mut state: HashMap<&str, VisitState> = HashMap::new();
    let mut adj: HashMap<&str, Vec<&str>> = HashMap::new();
    for t in tasks {
        state.insert(t.task_id.as_str(), VisitState::Unvisited);
        adj.insert(
            t.task_id.as_str(),
            t.dependencies.iter().map(|d| d.as_str()).collect(),
        );
    }

    fn has_cycle<'a>(
        node: &'a str,
        state: &mut HashMap<&'a str, VisitState>,
        adj: &HashMap<&'a str, Vec<&'a str>>,
    ) -> bool {
        state.insert(node, VisitState::Visiting);
        if let Some(deps) = adj.get(node) {
            for &dep in deps {
                match state.get(dep) {
                    Some(VisitState::Visiting) => return true,
                    Some(VisitState::Unvisited) => {
                        if has_cycle(dep, state, adj) {
                            return true;
                        }
                    }
                    _ => continue,
                }
            }
        }
        state.insert(node, VisitState::Visited);
        false
    }

    for t in tasks {
        let id = t.task_id.as_str();
        if state.get(id) == Some(&VisitState::Unvisited) && has_cycle(id, &mut state, &adj) {
            issues.push(format!(
                "Circular task dependency detected involving \"{}\".",
                id
            ));
            break;
        }
    }

    issues
}
