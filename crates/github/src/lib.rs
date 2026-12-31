use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Command;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RepoRemoteInfo {
    pub origin_url: Option<String>,
    pub current_branch: Option<String>,
}

/// Reads git origin URL and current branch locally without invoking external APIs
/// or assuming unverified GitHub CLI flags.
pub fn inspect_local_repo(repo_root: &Path) -> RepoRemoteInfo {
    let origin_url = Command::new("git")
        .args(["config", "--get", "remote.origin.url"])
        .current_dir(repo_root)
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty());

    let current_branch = Command::new("git")
        .args(["branch", "--show-current"])
        .current_dir(repo_root)
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty());

    RepoRemoteInfo {
        origin_url,
        current_branch,
    }
}

/// Formats a normalized task branch name safe for git refs.
pub fn format_task_branch(slug: &str) -> String {
    let cleaned: String = slug
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('-');
    if trimmed.is_empty() {
        "gantry/task".to_string()
    } else {
        format!("gantry/{trimmed}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_safe_git_branch_name() {
        assert_eq!(
            format_task_branch("Fix Camera Jitter!"),
            "gantry/fix-camera-jitter"
        );
        assert_eq!(format_task_branch("   "), "gantry/task");
    }
}
