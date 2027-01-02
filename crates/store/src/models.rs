use serde::{Deserialize, Serialize};
use workbench_core::RunState;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EngineKind {
    Generic,
    Godot,
    Unreal,
    AndroidStudio,
}

impl EngineKind {
    /// Parses the snake_case name used in the database and over RPC.
    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "generic" => Some(Self::Generic),
            "godot" => Some(Self::Godot),
            "unreal" => Some(Self::Unreal),
            "android_studio" => Some(Self::AndroidStudio),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Generic => "generic",
            Self::Godot => "godot",
            Self::Unreal => "unreal",
            Self::AndroidStudio => "android_studio",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CacheMode {
    Isolated,
    SharedReadonly,
    SharedSymlink,
}

impl CacheMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Isolated => "isolated",
            Self::SharedReadonly => "shared_readonly",
            Self::SharedSymlink => "shared_symlink",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WorkspaceStatus {
    Pending,
    Ready,
    Dirty,
    Removed,
    Error,
}

impl WorkspaceStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Ready => "ready",
            Self::Dirty => "dirty",
            Self::Removed => "removed",
            Self::Error => "error",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProviderTier {
    Paid,
    Free,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BudgetWindow {
    Daily,
    Monthly,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AdapterTier {
    Acp,
    StructuredCli,
    Pty,
    Fake,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NotificationSeverity {
    Info,
    Attention,
    Warning,
    Error,
}

/// Registered git repository metadata.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Project {
    pub id: String,
    pub display_name: String,
    pub root_path: String,
    pub default_branch: String,
    pub engine_kind: EngineKind,
    pub setup_command: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// Isolated per-task git worktree record.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Workspace {
    pub id: String,
    pub project_id: String,
    pub branch_name: String,
    pub worktree_path: String,
    pub base_commit: Option<String>,
    pub engine_profile: EngineKind,
    pub cache_mode: CacheMode,
    pub status: WorkspaceStatus,
    pub created_at: String,
    pub updated_at: String,
}

/// Coding task definition belonging to a project.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Task {
    pub id: String,
    pub project_id: String,
    pub workspace_id: Option<String>,
    pub title: String,
    pub prompt: String,
    pub base_branch: String,
    pub engine_profile: EngineKind,
    pub created_at: String,
    pub updated_at: String,
}

/// Execution attempt for a task. Follows the RunState state machine.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Run {
    pub id: String,
    pub task_id: String,
    pub workspace_id: String,
    pub adapter_id: String,
    pub adapter_tier: AdapterTier,
    pub routing_rule_id: Option<String>,
    pub active_profile_id: Option<String>,
    pub state: RunState,
    pub state_reason: Option<String>,
    pub exit_code: Option<i32>,
    pub pid: Option<u32>,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// Persisted append-only event row with strictly monotonic sequence number.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Event {
    pub seq: i64,
    pub run_id: Option<String>,
    pub event_method: String,
    pub kind: String,
    pub summary: String,
    pub payload_json: String,
    pub created_at: String,
}

/// Provider profile metadata. Credentials live strictly in the OS keyring and
/// are referenced ONLY via `key_ref` (e.g., "KEY_REF_1").
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ProviderProfile {
    pub id: String,
    pub display_name: String,
    pub provider: String,
    pub tier: ProviderTier,
    pub model_id: String,
    pub key_ref: String,
    pub enabled: bool,
    pub soft_budget_usd: Option<f64>,
    pub budget_window: Option<BudgetWindow>,
    pub created_at: String,
    pub updated_at: String,
}

/// Ordered routing rule with optional failover profile.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RoutingRule {
    pub id: String,
    pub name: String,
    pub priority: i32,
    pub primary_profile_id: String,
    pub fallback_profile_id: Option<String>,
    pub failover_on_429: bool,
    pub failover_on_timeout: bool,
    pub enabled: bool,
    pub created_at: String,
    pub updated_at: String,
}

/// Token and cost accounting record for a single model dispatch.
/// References `key_ref` only; never raw auth headers or API keys.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct UsageRecord {
    pub id: String,
    pub run_id: String,
    pub profile_id: Option<String>,
    pub key_ref: String,
    pub provider: String,
    pub model_id: String,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub estimated_usd: Option<f64>,
    pub http_status: Option<u16>,
    pub was_failover: bool,
    pub recorded_at: String,
}

/// User-facing attention notification.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Notification {
    pub id: String,
    pub run_id: Option<String>,
    pub severity: NotificationSeverity,
    pub kind: String,
    pub title: String,
    pub body: String,
    pub acknowledged_at: Option<String>,
    pub created_at: String,
}
