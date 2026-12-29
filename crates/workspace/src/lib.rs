use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum WorktreeError {
    #[error("git command failed ({command}): {stderr}")]
    GitFailed { command: String, stderr: String },
    #[error("worktree has uncommitted or untracked changes: {path}")]
    DirtyWorktree { path: String },
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("setup command failed with exit code {code:?}: {stderr}")]
    SetupFailed { code: Option<i32>, stderr: String },
}

/// Manages isolated per-task git worktrees using the standard `git` CLI.
/// Operations are serialized per repository path to prevent `.git` lock contention
/// when launching parallel tasks (finding from Spike 4c).
#[derive(Default)]
pub struct WorktreeManager {
    repo_locks: Mutex<HashMap<PathBuf, Arc<Mutex<()>>>>,
}

impl WorktreeManager {
    pub fn new() -> Self {
        Self::default()
    }

    fn lock_for(&self, repo_root: &Path) -> Arc<Mutex<()>> {
        let mut map = self.repo_locks.lock().expect("repo lock table poisoned");
        map.entry(repo_root.to_path_buf())
            .or_insert_with(|| Arc::new(Mutex::new(())))
            .clone()
    }

    fn run_git(cwd: &Path, args: &[&str]) -> Result<String, WorktreeError> {
        let out = Command::new("git").args(args).current_dir(cwd).output()?;
        if out.status.success() {
            Ok(String::from_utf8_lossy(&out.stdout).to_string())
        } else {
            Err(WorktreeError::GitFailed {
                command: format!("git {}", args.join(" ")),
                stderr: String::from_utf8_lossy(&out.stderr).trim().to_string(),
            })
        }
    }

    /// Creates a new isolated worktree on `branch_name` starting from `base_branch`.
    /// Never modifies files in `repo_root`.
    pub fn create(
        &self,
        repo_root: &Path,
        worktree_path: &Path,
        branch_name: &str,
        base_branch: &str,
    ) -> Result<String, WorktreeError> {
        let repo_lock = self.lock_for(repo_root);
        let _guard = repo_lock.lock().expect("repo mutex poisoned");

        let wt_str = worktree_path.to_string_lossy();
        Self::run_git(
            repo_root,
            &["worktree", "add", "-b", branch_name, &wt_str, base_branch],
        )?;
        let commit = Self::run_git(worktree_path, &["rev-parse", "HEAD"])?;
        Ok(commit.trim().to_string())
    }

    /// Executes an optional setup command strictly with `cwd = worktree_path`.
    pub fn run_setup(&self, worktree_path: &Path, command_line: &str) -> Result<(), WorktreeError> {
        #[cfg(windows)]
        let output = Command::new("cmd")
            .args(["/C", command_line])
            .current_dir(worktree_path)
            .output()?;
        #[cfg(not(windows))]
        let output = Command::new("sh")
            .args(["-c", command_line])
            .current_dir(worktree_path)
            .output()?;

        if output.status.success() {
            Ok(())
        } else {
            Err(WorktreeError::SetupFailed {
                code: output.status.code(),
                stderr: String::from_utf8_lossy(&output.stderr).trim().to_string(),
            })
        }
    }

    /// Returns true if the worktree contains modified or untracked files.
    pub fn is_dirty(&self, worktree_path: &Path) -> Result<bool, WorktreeError> {
        let status = Self::run_git(worktree_path, &["status", "--porcelain"])?;
        Ok(!status.trim().is_empty())
    }

    /// Removes a worktree. Refuses dirty worktrees unless `force` is explicitly true.
    pub fn remove(
        &self,
        repo_root: &Path,
        worktree_path: &Path,
        branch_name: Option<&str>,
        force: bool,
    ) -> Result<(), WorktreeError> {
        let repo_lock = self.lock_for(repo_root);
        let _guard = repo_lock.lock().expect("repo mutex poisoned");

        if !force && worktree_path.exists() && self.is_dirty(worktree_path)? {
            return Err(WorktreeError::DirtyWorktree {
                path: worktree_path.to_string_lossy().to_string(),
            });
        }

        let wt_str = worktree_path.to_string_lossy();
        if force {
            Self::run_git(repo_root, &["worktree", "remove", "--force", &wt_str])?;
        } else {
            Self::run_git(repo_root, &["worktree", "remove", &wt_str])?;
        }
        Self::run_git(repo_root, &["worktree", "prune"])?;

        if let Some(branch) = branch_name {
            let flag = if force { "-D" } else { "-d" };
            let _ = Self::run_git(repo_root, &["branch", flag, branch]);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn full_worktree_lifecycle_refuses_dirty_then_forces() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let base = std::env::temp_dir().join(format!("gantry_wt_unit_{nanos}"));
        let repo = base.join("repo");
        let wt = base.join("wt-1");
        fs::create_dir_all(&repo).unwrap();

        let mgr = WorktreeManager::new();
        WorktreeManager::run_git(&repo, &["init", "-b", "main"]).unwrap();
        WorktreeManager::run_git(&repo, &["config", "user.email", "t@example.invalid"]).unwrap();
        WorktreeManager::run_git(&repo, &["config", "user.name", "Test"]).unwrap();
        fs::write(repo.join("README.md"), "# Test\n").unwrap();
        WorktreeManager::run_git(&repo, &["add", "."]).unwrap();
        WorktreeManager::run_git(&repo, &["commit", "-m", "init"]).unwrap();

        let commit = mgr.create(&repo, &wt, "wb/t1", "main").unwrap();
        assert!(!commit.is_empty());
        mgr.run_setup(&wt, "echo ok > .marker").unwrap();
        assert!(mgr.is_dirty(&wt).unwrap());
        assert!(!mgr.is_dirty(&repo).unwrap());

        assert!(matches!(
            mgr.remove(&repo, &wt, Some("wb/t1"), false),
            Err(WorktreeError::DirtyWorktree { .. })
        ));
        mgr.remove(&repo, &wt, Some("wb/t1"), true).unwrap();
        assert!(!wt.exists());
        assert!(!mgr.is_dirty(&repo).unwrap());
        let _ = fs::remove_dir_all(base);
    }
}
