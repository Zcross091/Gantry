use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Canonical 7-state run lifecycle defined in docs/architecture.md Section 3.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RunState {
    Queued,
    Running,
    WaitingInput,
    NeedsApproval,
    Done,
    Failed,
    Cancelled,
}

impl RunState {
    pub fn is_terminal(self) -> bool {
        matches!(self, Self::Done | Self::Failed | Self::Cancelled)
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Queued => "queued",
            Self::Running => "running",
            Self::WaitingInput => "waiting_input",
            Self::NeedsApproval => "needs_approval",
            Self::Done => "done",
            Self::Failed => "failed",
            Self::Cancelled => "cancelled",
        }
    }

    /// Returns true if transitioning from `self` to `next` is permitted by the
    /// Step 1 state machine matrix. Self-transitions and terminal exits are rejected.
    pub fn can_transition_to(self, next: Self) -> bool {
        matches!(
            (self, next),
            (Self::Queued, Self::Running | Self::Failed | Self::Cancelled)
                | (
                    Self::Running,
                    Self::WaitingInput
                        | Self::NeedsApproval
                        | Self::Done
                        | Self::Failed
                        | Self::Cancelled
                )
                | (
                    Self::WaitingInput,
                    Self::Running | Self::Failed | Self::Cancelled
                )
                | (
                    Self::NeedsApproval,
                    Self::Running | Self::Failed | Self::Cancelled
                )
        )
    }

    /// Validates a transition and returns the target state or `InvalidTransition`.
    pub fn transition(self, next: Self) -> Result<Self, InvalidTransition> {
        if self.can_transition_to(next) {
            Ok(next)
        } else {
            Err(InvalidTransition {
                from: self,
                to: next,
            })
        }
    }
}

/// Maps to JSON-RPC error code -32001 (ERR_INVALID_TRANSITION).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
#[error("invalid run state transition from {from:?} to {to:?}")]
pub struct InvalidTransition {
    pub from: RunState,
    pub to: RunState,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_happy_path_with_input_and_approval() {
        let mut s = RunState::Queued;
        s = s.transition(RunState::Running).unwrap();
        s = s.transition(RunState::WaitingInput).unwrap();
        s = s.transition(RunState::Running).unwrap();
        s = s.transition(RunState::NeedsApproval).unwrap();
        s = s.transition(RunState::Running).unwrap();
        s = s.transition(RunState::Done).unwrap();
        assert!(s.is_terminal());
    }

    #[test]
    fn rejects_terminal_and_self_transitions() {
        assert!(RunState::Running.transition(RunState::Running).is_err());
        assert!(RunState::Queued.transition(RunState::Done).is_err());
        for terminal in [RunState::Done, RunState::Failed, RunState::Cancelled] {
            for target in [
                RunState::Queued,
                RunState::Running,
                RunState::WaitingInput,
                RunState::NeedsApproval,
                RunState::Done,
                RunState::Failed,
                RunState::Cancelled,
            ] {
                assert!(
                    terminal.transition(target).is_err(),
                    "{terminal:?} -> {target:?} must be rejected"
                );
            }
        }
    }
}
