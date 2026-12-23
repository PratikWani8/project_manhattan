use serde::{Deserialize, Serialize};
use std::fmt;

use crate::errors::RuntimeError;
use crate::grpc::proto;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExecutionState {
    Queued,
    Running,
    MastermindCompleted,
    WorkhorseCompleted,
    Validating,
    DevilsAdvocateReview,
    CorrectionRequired,
    Completed,
    Failed,
    RequiresManualReview,
    Cancelled,
}

impl ExecutionState {
    pub fn as_str(&self) -> &'static str {
        match self {
            ExecutionState::Queued => "queued",
            ExecutionState::Running => "running",
            ExecutionState::MastermindCompleted => "mastermind_completed",
            ExecutionState::WorkhorseCompleted => "workhorse_completed",
            ExecutionState::Validating => "validating",
            ExecutionState::DevilsAdvocateReview => "devils_advocate_review",
            ExecutionState::CorrectionRequired => "correction_required",
            ExecutionState::Completed => "completed",
            ExecutionState::Failed => "failed",
            ExecutionState::RequiresManualReview => "requires_manual_review",
            ExecutionState::Cancelled => "cancelled",
        }
    }

    pub fn is_terminal(&self) -> bool {
        matches!(
            self,
            ExecutionState::Completed
                | ExecutionState::Failed
                | ExecutionState::RequiresManualReview
                | ExecutionState::Cancelled
        )
    }

    pub fn can_transition_to(&self, next: ExecutionState) -> bool {
        use ExecutionState::*;
        if self.is_terminal() {
            return false;
        }
        matches!(
            (*self, next),
            (Queued, Running | Cancelled | Failed)
                | (Running, MastermindCompleted | Failed | Cancelled)
                | (
                    MastermindCompleted,
                    Running | WorkhorseCompleted | CorrectionRequired | Failed | Cancelled
                )
                | (
                    WorkhorseCompleted,
                    Validating | Failed | Cancelled
                )
                | (
                    Validating,
                    DevilsAdvocateReview | Failed | Cancelled
                )
                | (
                    DevilsAdvocateReview,
                    CorrectionRequired | Completed | RequiresManualReview | Failed | Cancelled
                )
                | (
                    CorrectionRequired,
                    Running | MastermindCompleted | WorkhorseCompleted | Failed | Cancelled
                )
        )
    }

    pub fn transition(&mut self, next: ExecutionState) -> Result<(), RuntimeError> {
        if !self.can_transition_to(next) {
            return Err(RuntimeError::InvalidTransition {
                from: self.as_str().to_string(),
                to: next.as_str().to_string(),
            });
        }
        *self = next;
        Ok(())
    }

    pub fn to_proto(&self) -> i32 {
        match self {
            ExecutionState::Queued => proto::ExecutionState::Queued as i32,
            ExecutionState::Running => proto::ExecutionState::Running as i32,
            ExecutionState::MastermindCompleted => proto::ExecutionState::MastermindCompleted as i32,
            ExecutionState::WorkhorseCompleted => proto::ExecutionState::WorkhorseCompleted as i32,
            ExecutionState::Validating => proto::ExecutionState::Validating as i32,
            ExecutionState::DevilsAdvocateReview => proto::ExecutionState::DevilsAdvocateReview as i32,
            ExecutionState::CorrectionRequired => proto::ExecutionState::CorrectionRequired as i32,
            ExecutionState::Completed => proto::ExecutionState::Completed as i32,
            ExecutionState::Failed => proto::ExecutionState::Failed as i32,
            ExecutionState::RequiresManualReview => proto::ExecutionState::RequiresManualReview as i32,
            ExecutionState::Cancelled => proto::ExecutionState::Cancelled as i32,
        }
    }
}

impl fmt::Display for ExecutionState {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}
