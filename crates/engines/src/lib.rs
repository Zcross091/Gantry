use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EngineKind {
    Generic,
    Godot,
    Unreal,
    Unity,
    AndroidStudio,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CacheMode {
    Isolated,
    SharedReadonly,
    SharedSymlink,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EngineProfile {
    pub kind: EngineKind,
    pub default_cache_mode: CacheMode,
    pub cache_dirs: Vec<String>,
    pub marker_files: Vec<String>,
}

/// Detects project engine type using well-known root marker files only.
/// Always defaults cache_mode to `Isolated` until Spike 4d measurements confirm
/// copy-on-write cloning is safe on target filesystems.
/// Checks Unreal (*.uproject) before Godot (project.godot) to handle mixed repos.
/// Checks Unity (Assets + ProjectSettings) after Unreal but before Godot.
pub fn detect_engine(repo_root: &Path) -> EngineProfile {
    // Check Unreal first (*.uproject)
    if let Ok(entries) = std::fs::read_dir(repo_root) {
        for entry in entries.flatten() {
            if entry
                .path()
                .extension()
                .and_then(|s| s.to_str())
                .map(|ext| ext.eq_ignore_ascii_case("uproject"))
                .unwrap_or(false)
            {
                return EngineProfile {
                    kind: EngineKind::Unreal,
                    default_cache_mode: CacheMode::Isolated,
                    cache_dirs: vec![
                        "Intermediate".to_string(),
                        "Saved".to_string(),
                        "DerivedDataCache".to_string(),
                    ],
                    marker_files: vec!["*.uproject".to_string()],
                };
            }
        }
    }

    // Unity detection - check for Unity project structure (Assets + ProjectSettings)
    if repo_root.join("Assets").exists() && repo_root.join("ProjectSettings").exists() {
        return EngineProfile {
            kind: EngineKind::Unity,
            default_cache_mode: CacheMode::Isolated,
            cache_dirs: vec![
                "Library".to_string(),
                "Temp".to_string(),
                "Logs".to_string(),
                "obj".to_string(),
                "Build".to_string(),
            ],
            marker_files: vec![
                "Assets".to_string(),
                "ProjectSettings".to_string(),
                "Packages/manifest.json".to_string(),
            ],
        };
    }

    // Check Godot (project.godot)
    if repo_root.join("project.godot").exists() {
        return EngineProfile {
            kind: EngineKind::Godot,
            default_cache_mode: CacheMode::Isolated,
            cache_dirs: vec![".godot".to_string()],
            marker_files: vec!["project.godot".to_string()],
        };
    }

    if repo_root.join("settings.gradle.kts").exists()
        || repo_root.join("settings.gradle").exists()
        || repo_root.join("build.gradle.kts").exists()
    {
        return EngineProfile {
            kind: EngineKind::AndroidStudio,
            default_cache_mode: CacheMode::Isolated,
            cache_dirs: vec![
                ".gradle".to_string(),
                "build".to_string(),
                "app/build".to_string(),
            ],
            marker_files: vec![
                "settings.gradle.kts".to_string(),
                "settings.gradle".to_string(),
                "build.gradle.kts".to_string(),
            ],
        };
    }

    EngineProfile {
        kind: EngineKind::Generic,
        default_cache_mode: CacheMode::Isolated,
        cache_dirs: vec![],
        marker_files: vec![],
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("gantry_eng_{tag}_{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn detects_godot_and_defaults_isolated() {
        let dir = temp_dir("godot");
        fs::write(dir.join("project.godot"), "config_version=5\n").unwrap();
        let profile = detect_engine(&dir);
        assert_eq!(profile.kind, EngineKind::Godot);
        assert_eq!(profile.default_cache_mode, CacheMode::Isolated);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn detects_android_studio_and_generic_fallback() {
        let android = temp_dir("android");
        fs::write(android.join("settings.gradle.kts"), "").unwrap();
        assert_eq!(detect_engine(&android).kind, EngineKind::AndroidStudio);
        let _ = fs::remove_dir_all(android);

        let generic = temp_dir("generic");
        assert_eq!(detect_engine(&generic).kind, EngineKind::Generic);
        let _ = fs::remove_dir_all(generic);
    }

    #[test]
    fn detects_unity_and_cache_dirs() {
        let unity = temp_dir("unity");
        fs::create_dir_all(unity.join("Assets")).unwrap();
        fs::create_dir_all(unity.join("ProjectSettings")).unwrap();
        fs::create_dir_all(unity.join("Packages")).unwrap();
        fs::write(unity.join("Packages/manifest.json"), "{}").unwrap();
        let profile = detect_engine(&unity);
        assert_eq!(profile.kind, EngineKind::Unity);
        assert_eq!(profile.default_cache_mode, CacheMode::Isolated);
        assert!(profile.cache_dirs.contains(&"Library".to_string()));
        assert!(profile.cache_dirs.contains(&"Temp".to_string()));
        assert!(profile.cache_dirs.contains(&"Logs".to_string()));
        assert!(profile.cache_dirs.contains(&"obj".to_string()));
        assert!(profile.cache_dirs.contains(&"Build".to_string()));
        let _ = fs::remove_dir_all(unity);
    }

    #[test]
    fn detects_unreal_before_godot_in_mixed_repo() {
        let dir = temp_dir("mixed");
        fs::write(dir.join("project.godot"), "config_version=5\n").unwrap();
        fs::write(dir.join("MyProject.uproject"), "{}").unwrap();
        let profile = detect_engine(&dir);
        assert_eq!(profile.kind, EngineKind::Unreal);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn detects_unity_before_godot_in_mixed_repo() {
        let dir = temp_dir("mixed_unity_godot");
        fs::write(dir.join("project.godot"), "config_version=5\n").unwrap();
        fs::create_dir_all(dir.join("Assets")).unwrap();
        fs::create_dir_all(dir.join("ProjectSettings")).unwrap();
        fs::create_dir_all(dir.join("Packages")).unwrap();
        fs::write(dir.join("Packages/manifest.json"), "{}").unwrap();
        let profile = detect_engine(&dir);
        assert_eq!(profile.kind, EngineKind::Unity);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn detects_unreal_before_unity_in_mixed_repo() {
        let dir = temp_dir("mixed_unreal_unity");
        fs::create_dir_all(dir.join("Assets")).unwrap();
        fs::create_dir_all(dir.join("ProjectSettings")).unwrap();
        fs::create_dir_all(dir.join("Packages")).unwrap();
        fs::write(dir.join("Packages/manifest.json"), "{}").unwrap();
        fs::write(dir.join("MyProject.uproject"), "{}").unwrap();
        let profile = detect_engine(&dir);
        assert_eq!(profile.kind, EngineKind::Unreal);
        let _ = fs::remove_dir_all(dir);
    }
}
