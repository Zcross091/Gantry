pub mod acp;
pub mod fake;

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::mpsc::Receiver;
use thiserror::Error;

/// Error surface for AgentAdapter operations.
#[derive(Debug, Error)]
pub enum AdapterError {
    #[error("failed to load fixture or resource: {0}")]
    Io(#[from] std::io::Error),
    #[error("failed to parse adapter event: {0}")]
    Parse(#[from] serde_json::Error),
    #[error("session not started")]
    NotStarted,
    #[error("session already stopped")]
    AlreadyStopped,
    #[error("adapter error: {0}")]
    Other(String),
}

/// Integration priority tier supported by an adapter.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AdapterMode {
    Acp,
    StructuredCli,
    Pty,
    Fake,
}

/// Static capability flags reported by an adapter before starting a run.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdapterCapabilities {
    pub adapter_id: String,
    pub mode: AdapterMode,
    pub supports_structured_events: bool,
    pub supports_approvals: bool,
    pub supports_user_input: bool,
    pub supports_cancel: bool,
    pub supports_pty_attach: bool,
}

/// Input parameters passed to `AgentAdapter::start`.
/// Note: API keys are NEVER placed in config files or logged here; callers pass
/// only a `key_ref` handle (resolved transiently in daemon memory when needed).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StartRequest {
    pub run_id: String,
    pub worktree_path: PathBuf,
    pub prompt: String,
    pub key_ref: Option<String>,
}

/// Input message forwarded to a running or waiting adapter via `AgentAdapter::send`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AdapterInput {
    UserReply {
        text: String,
    },
    ApprovalDecision {
        approval_id: String,
        allow: bool,
        note: Option<String>,
    },
    TerminalBytes {
        data_b64: String,
    },
}

/// Discriminator listing every normalized event kind an adapter may emit.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AdapterEventKind {
    /// Subprocess or fake session started inside the assigned worktree.
    Started,
    /// Streaming text chunk from the agent response.
    OutputDelta,
    /// High-level milestone or plan update.
    Progress,
    /// Agent began executing a tool call (file read/write, command, etc.).
    ToolCallStarted,
    /// Agent finished a tool call with success/error status.
    ToolCallFinished,
    /// Agent paused and requires free-form user input (`running -> waiting_input`).
    InputRequested,
    /// Agent paused and requires explicit allow/deny decision (`running -> needs_approval`).
    ApprovalRequested,
    /// Agent finished the run normally (`running -> done`).
    Completed,
    /// Agent encountered an unrecoverable error or unexpected exit (`-> failed`).
    Failed,
    /// Agent stopped following explicit cancellation (`-> cancelled`).
    Cancelled,
    /// Non-protocol stderr diagnostic line (scrubbed of secret values).
    Diagnostic,
}

/// Normalized event envelope emitted by any AgentAdapter implementation.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AdapterEvent {
    pub ts: String,
    pub kind: AdapterEventKind,
    pub summary: String,
    #[serde(default)]
    pub payload: serde_json::Value,
}

/// Receiver-backed event stream yielded by `AgentAdapter::events`.
pub type AdapterEventStream = Receiver<AdapterEvent>;

/// Minimal, synchronous-friendly adapter contract for driving coding agents.
/// Keep this boring until a second concrete adapter requires async streaming traits.
pub trait AgentAdapter: Send {
    /// Declares integration tier and supported interaction capabilities.
    fn capabilities(&self) -> AdapterCapabilities;

    /// Launches the agent session strictly inside `req.worktree_path`.
    fn start(&mut self, req: StartRequest) -> Result<(), AdapterError>;

    /// Sends a user reply, approval decision, or raw terminal bytes to the session.
    fn send(&mut self, input: AdapterInput) -> Result<(), AdapterError>;

    /// Requests graceful shutdown of the active session (then forced stop on timeout).
    fn stop(&mut self) -> Result<(), AdapterError>;

    /// Takes ownership of the event stream produced by this adapter instance.
    fn events(&mut self) -> Result<AdapterEventStream, AdapterError>;
}
