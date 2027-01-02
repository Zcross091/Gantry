use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use thiserror::Error;

/// Splits a command line into program and arguments, respecting quotes and escapes.
/// This avoids shell interpolation and prevents command injection.
fn split_command_line(line: &str) -> Result<(String, Vec<String>), WorktreeError> {
    let mut args = Vec::new();
    let mut current = String::new();
    let mut in_single_quote = false;
    let mut in_double_quote = false;
    let mut chars = line.chars().peekable();

    while let Some(c) = chars.next() {
        match c {
            '\'' if !in_double_quote => {
                in_single_quote = !in_single_quote;
            }
            '"' if !in_single_quote => {
                in_double_quote = !in_double_quote;
            }
            '\\' if in_double_quote => {
                // Handle escaped characters inside double quotes
                if let Some(&next_c) = chars.peek() {
                    if matches!(next_c, '"' | '\\' | '$' | '`') {
                        current.push(chars.next().unwrap());
                    } else {
                        current.push(c);
                    }
                } else {
                    current.push(c);
                }
            }
            ' ' | '\t' | '\n' if !in_single_quote && !in_double_quote => {
                if !current.is_empty() {
                    args.push(std::mem::take(&mut current));
                }
            }
            _ => {
                current.push(c);
            }
        }
    }

    if in_single_quote || in_double_quote {
        return Err(WorktreeError::SetupFailed {
            code: None,
            stderr: "unclosed quote in command line".to_string(),
        });
    }

    if !current.is_empty() {
        args.push(current);
    }

    if args.is_empty() {
        return Err(WorktreeError::SetupFailed {
            code: None,
            stderr: "empty command line".to_string(),
        });
    }

    let program = args.remove(0);
    Ok((program, args))
}

/// Finds `program` in `dirs`, trying each extension in `exts` (Windows `PATHEXT`).
///
/// Rust's `Command` does not apply `PATHEXT`, so on Windows a shim such as
/// `npm.cmd` is not found by the bare name `npm`. A program that already has an
/// extension is tried as written. Names containing a path separator are left to
/// the OS, so this returns `None` for them.
pub fn resolve_in(program: &str, dirs: &[PathBuf], exts: &[String]) -> Option<PathBuf> {
    if program.contains(['/', '\\']) {
        return None;
    }
    let has_extension = Path::new(program).extension().is_some();
    for dir in dirs {
        let candidates: Vec<String> = if has_extension {
            vec![program.to_string()]
        } else {
            exts.iter().map(|ext| format!("{program}{ext}")).collect()
        };
        for name in candidates {
            let path = dir.join(name);
            if path.is_file() {
                return Some(path);
            }
        }
    }
    None
}

/// Returns the executable to spawn for a setup command. On Windows this resolves
/// the name through `PATH` and `PATHEXT`. Elsewhere the name is used unchanged.
fn resolve_program(program: &str) -> String {
    #[cfg(windows)]
    {
        let dirs: Vec<PathBuf> = std::env::var_os("PATH")
            .map(|p| std::env::split_paths(&p).collect())
            .unwrap_or_default();
        let exts: Vec<String> = std::env::var("PATHEXT")
            .unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD".to_string())
            .split(';')
            .filter(|e| !e.is_empty())
            .map(str::to_string)
            .collect();
        if let Some(found) = resolve_in(program, &dirs, &exts) {
            return found.to_string_lossy().into_owned();
        }
    }
    program.to_string()
}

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
    #[error("invalid {what} name {name:?}: {reason}")]
    InvalidRefName {
        what: &'static str,
        name: String,
        reason: String,
    },
}

/// Checks that `name` is safe to hand to git as a branch or base ref.
///
/// Rejects an empty name and a leading `-`, which git would read as an option.
/// Everything else goes through `git check-ref-format --branch`, which enforces
/// git's own ref rules.
fn validate_ref_name(
    repo_root: &Path,
    what: &'static str,
    name: &str,
) -> Result<(), WorktreeError> {
    let invalid = |reason: &str| WorktreeError::InvalidRefName {
        what,
        name: name.to_string(),
        reason: reason.to_string(),
    };
    if name.trim().is_empty() {
        return Err(invalid("name is empty"));
    }
    if name.starts_with('-') {
        return Err(invalid("must not start with '-'"));
    }
    let status = Command::new("git")
        .args(["check-ref-format", "--branch", name])
        .current_dir(repo_root)
        .output()?;
    if !status.status.success() {
        return Err(invalid("rejected by git check-ref-format"));
    }
    Ok(())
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
        validate_ref_name(repo_root, "branch", branch_name)?;
        validate_ref_name(repo_root, "base branch", base_branch)?;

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
    /// The command is parsed into program + arguments without shell interpolation
    /// to prevent command injection vulnerabilities.
    pub fn run_setup(&self, worktree_path: &Path, command_line: &str) -> Result<(), WorktreeError> {
        let (program, args) = split_command_line(command_line)?;

        let output = Command::new(resolve_program(&program))
            .args(&args)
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
    ///
    /// Branch handling:
    /// - The branch tip is first saved under `refs/gantry/archive/<branch>-<nanos>`,
    ///   so the task's commits stay reachable even if the branch is deleted.
    /// - `force` deletes the branch with `-D`. Without `force` the branch is kept,
    ///   so its commits remain visible to the user.
    ///
    /// Returns the archive ref that was written, if a branch was given.
    pub fn remove(
        &self,
        repo_root: &Path,
        worktree_path: &Path,
        branch_name: Option<&str>,
        force: bool,
    ) -> Result<Option<String>, WorktreeError> {
        let repo_lock = self.lock_for(repo_root);
        let _guard = repo_lock.lock().expect("repo mutex poisoned");

        if !force && worktree_path.exists() && self.is_dirty(worktree_path)? {
            return Err(WorktreeError::DirtyWorktree {
                path: worktree_path.to_string_lossy().to_string(),
            });
        }

        // Archive before anything is removed, so a failure later cannot lose the tip.
        let archive_ref = match branch_name {
            Some(branch) => Some(Self::archive_branch_tip(repo_root, branch)?),
            None => None,
        };

        let wt_str = worktree_path.to_string_lossy();
        if force {
            Self::run_git(repo_root, &["worktree", "remove", "--force", &wt_str])?;
        } else {
            Self::run_git(repo_root, &["worktree", "remove", &wt_str])?;
        }
        Self::run_git(repo_root, &["worktree", "prune"])?;

        if let (Some(branch), true) = (branch_name, force) {
            // Failures are returned, not ignored. The archive ref already holds the tip.
            Self::run_git(repo_root, &["branch", "-D", branch])?;
        }
        Ok(archive_ref)
    }

    /// Writes `refs/gantry/archive/<branch>-<nanos>` pointing at the branch tip and
    /// returns the ref name. The timestamp keeps an earlier archive from being
    /// overwritten when the same branch name is reused.
    fn archive_branch_tip(repo_root: &Path, branch: &str) -> Result<String, WorktreeError> {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let reference = format!("refs/gantry/archive/{branch}-{nanos}");
        Self::run_git(repo_root, &["update-ref", &reference, branch])?;
        Ok(reference)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn split_command_line_simple() {
        let (prog, args) = split_command_line("echo hello world").unwrap();
        assert_eq!(prog, "echo");
        assert_eq!(args, vec!["hello", "world"]);
    }

    #[test]
    fn split_command_line_single_quotes() {
        let (prog, args) = split_command_line(r#"echo 'hello world'"#).unwrap();
        assert_eq!(prog, "echo");
        assert_eq!(args, vec!["hello world"]);
    }

    #[test]
    fn split_command_line_double_quotes() {
        let (prog, args) = split_command_line(r#"echo "hello world""#).unwrap();
        assert_eq!(prog, "echo");
        assert_eq!(args, vec!["hello world"]);
    }

    #[test]
    fn split_command_line_escaped_quotes() {
        let (prog, args) = split_command_line(r#"echo "hello \"world\"""#).unwrap();
        assert_eq!(prog, "echo");
        assert_eq!(args, vec!["hello \"world\""]);
    }

    #[test]
    fn split_command_line_with_args() {
        let (prog, args) = split_command_line("cargo build --release --bin myapp").unwrap();
        assert_eq!(prog, "cargo");
        assert_eq!(args, vec!["build", "--release", "--bin", "myapp"]);
    }

    #[test]
    fn split_command_line_empty_fails() {
        let err = split_command_line("").unwrap_err();
        assert!(matches!(err, WorktreeError::SetupFailed { .. }));
    }

    #[test]
    fn split_command_line_unclosed_quote_fails() {
        let err = split_command_line(r#"echo "hello"#).unwrap_err();
        assert!(matches!(err, WorktreeError::SetupFailed { .. }));
    }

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
        // Use a simple command without shell redirection
        mgr.run_setup(&wt, "echo ok").unwrap();
        // Create a file to make the worktree dirty (since we can't use shell redirection anymore)
        fs::write(wt.join(".marker"), "ok").unwrap();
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

    #[test]
    #[test]
    fn forced_removal_archives_branch_commits_before_deleting_branch() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let base = std::env::temp_dir().join(format!("gantry_wt_archive_{nanos}"));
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

        mgr.create(&repo, &wt, "wb/keep", "main").unwrap();
        fs::write(wt.join("agent.txt"), "work").unwrap();
        WorktreeManager::run_git(&wt, &["add", "."]).unwrap();
        WorktreeManager::run_git(&wt, &["commit", "-m", "agent work"]).unwrap();
        let tip = WorktreeManager::run_git(&repo, &["rev-parse", "wb/keep"])
            .unwrap()
            .trim()
            .to_string();

        let archive = mgr
            .remove(&repo, &wt, Some("wb/keep"), true)
            .unwrap()
            .expect("archive ref written");

        // The branch is gone, but its tip is still reachable through the archive ref.
        assert!(WorktreeManager::run_git(&repo, &["rev-parse", "--verify", "wb/keep"]).is_err());
        let archived = WorktreeManager::run_git(&repo, &["rev-parse", &archive])
            .unwrap()
            .trim()
            .to_string();
        assert_eq!(archived, tip);
        let _ = fs::remove_dir_all(base);
    }

    #[test]
    fn non_forced_removal_keeps_the_branch() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let base = std::env::temp_dir().join(format!("gantry_wt_keep_{nanos}"));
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

        mgr.create(&repo, &wt, "wb/clean", "main").unwrap();
        mgr.remove(&repo, &wt, Some("wb/clean"), false).unwrap();
        assert!(WorktreeManager::run_git(&repo, &["rev-parse", "--verify", "wb/clean"]).is_ok());
        let _ = fs::remove_dir_all(base);
    }

    #[test]
    fn create_rejects_names_git_would_misread() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let base = std::env::temp_dir().join(format!("gantry_wt_names_{nanos}"));
        let repo = base.join("repo");
        fs::create_dir_all(&repo).unwrap();
        WorktreeManager::run_git(&repo, &["init", "-b", "main"]).unwrap();

        let mgr = WorktreeManager::new();
        let wt = base.join("wt");
        for bad in [
            "",
            "   ",
            "-x",
            "--upload-pack=evil",
            "a..b",
            "bad name",
            "x~1",
        ] {
            let err = mgr.create(&repo, &wt, bad, "main").unwrap_err();
            assert!(
                matches!(err, WorktreeError::InvalidRefName { what: "branch", .. }),
                "branch {bad:?} should be rejected, got {err:?}"
            );
        }
        let err = mgr.create(&repo, &wt, "wb/ok", "-evil").unwrap_err();
        assert!(matches!(
            err,
            WorktreeError::InvalidRefName {
                what: "base branch",
                ..
            }
        ));
        assert!(!wt.exists(), "nothing is created for rejected names");
        let _ = fs::remove_dir_all(base);
    }

    #[test]
    fn resolve_in_applies_pathext_to_bare_names() {
        let base = std::env::temp_dir().join(format!(
            "gantry_resolve_{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&base).unwrap();
        fs::write(base.join("tool.CMD"), "@echo off").unwrap();
        fs::write(base.join("plain"), "#!/bin/sh").unwrap();
        let dirs = vec![base.clone()];
        let exts = vec![".EXE".to_string(), ".CMD".to_string()];

        // A bare name finds the shim through PATHEXT.
        assert_eq!(
            resolve_in("tool", &dirs, &exts),
            Some(base.join("tool.CMD"))
        );
        // An extensionless file is not picked up by a bare name.
        assert_eq!(resolve_in("plain", &dirs, &exts), None);
        // A name that already has an extension is tried as written.
        assert_eq!(
            resolve_in("tool.CMD", &dirs, &exts),
            Some(base.join("tool.CMD"))
        );
        // Explicit paths are left to the OS.
        assert_eq!(resolve_in("sub/tool", &dirs, &exts), None);
        let _ = fs::remove_dir_all(base);
    }
}
