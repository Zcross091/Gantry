use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use thiserror::Error;

const KEYRING_SERVICE: &str = "gantry.workbench";

#[derive(Debug, Error)]
pub enum RouterError {
    #[error("key_ref not found in secret store: {0}")]
    KeyRefMissing(String),
    #[error("no eligible provider profile matched rule {0}")]
    NoEligibleProfile(String),
    #[error("all profiles exhausted for rule {0}")]
    AllProfilesExhausted(String),
    #[error("keyring error: {0}")]
    Keyring(String),
}

/// Abstract secret lookup keyed strictly by opaque `key_ref` handle (e.g., "KEY_REF_1").
/// Implementations MUST never log or persist returned secret values.
pub trait KeyStore: Send + Sync {
    fn has_key(&self, key_ref: &str) -> bool;
    fn resolve_transient(&self, key_ref: &str) -> Result<String, RouterError>;
}

/// In-memory keystore used exclusively in deterministic unit tests.
#[derive(Default)]
pub struct InMemoryKeyStore {
    entries: HashMap<String, String>,
}

impl InMemoryKeyStore {
    pub fn insert(&mut self, key_ref: impl Into<String>, value: impl Into<String>) {
        self.entries.insert(key_ref.into(), value.into());
    }
}

impl KeyStore for InMemoryKeyStore {
    fn has_key(&self, key_ref: &str) -> bool {
        self.entries.contains_key(key_ref)
    }

    fn resolve_transient(&self, key_ref: &str) -> Result<String, RouterError> {
        self.entries
            .get(key_ref)
            .cloned()
            .ok_or_else(|| RouterError::KeyRefMissing(key_ref.to_string()))
    }
}

/// OS Keychain (macOS) / Windows Credential Manager implementation via `keyring`.
#[cfg(feature = "os-keyring")]
pub struct OsKeyringStore;

#[cfg(feature = "os-keyring")]
impl KeyStore for OsKeyringStore {
    fn has_key(&self, key_ref: &str) -> bool {
        keyring::Entry::new(KEYRING_SERVICE, key_ref)
            .and_then(|entry| entry.get_password())
            .is_ok()
    }

    fn resolve_transient(&self, key_ref: &str) -> Result<String, RouterError> {
        keyring::Entry::new(KEYRING_SERVICE, key_ref)
            .map_err(|e| RouterError::Keyring(e.to_string()))?
            .get_password()
            .map_err(|_| RouterError::KeyRefMissing(key_ref.to_string()))
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RouteProfile {
    pub id: String,
    pub provider: String,
    pub model_id: String,
    pub key_ref: String,
    pub enabled: bool,
    pub soft_budget_usd: Option<f64>,
    pub spent_usd: f64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RouteRule {
    pub id: String,
    pub primary_profile_id: String,
    pub fallback_profile_id: Option<String>,
    pub failover_on_429: bool,
    pub failover_on_timeout: bool,
    #[serde(default = "default_failover_on_server_error")]
    pub failover_on_server_error: bool,
}

fn default_failover_on_server_error() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FailoverEvent {
    pub from_profile_id: String,
    pub to_profile_id: String,
    pub from_key_ref: String,
    pub to_key_ref: String,
    pub cause: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BudgetWarning {
    pub profile_id: String,
    pub key_ref: String,
    pub threshold_pct: u8,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DispatchFailure {
    Http429RateLimit,
    Http5xxTransient,
    Timeout,
    NetworkUnreachable,
    Fatal,
}

#[derive(Debug, Clone)]
pub struct RouteDecision {
    pub profile: RouteProfile,
    pub failover: Option<FailoverEvent>,
    pub budget_warning: Option<BudgetWarning>,
}

/// Selects provider profiles by rule with rate-limit/timeout failover and soft budget warnings.
/// Never logs or embeds secret values inside decision structs.
pub fn select_route(
    rule: &RouteRule,
    profiles: &[RouteProfile],
    keys: &dyn KeyStore,
    prior_failure: Option<DispatchFailure>,
) -> Result<RouteDecision, RouterError> {
    let find = |id: &str| profiles.iter().find(|p| p.id == id && p.enabled);

    let primary = find(&rule.primary_profile_id);
    let fallback = rule.fallback_profile_id.as_deref().and_then(find);

    let should_failover = match prior_failure {
        Some(DispatchFailure::Http429RateLimit) => rule.failover_on_429,
        Some(DispatchFailure::Http5xxTransient) => rule.failover_on_server_error,
        Some(DispatchFailure::Timeout | DispatchFailure::NetworkUnreachable) => {
            rule.failover_on_timeout
        }
        Some(DispatchFailure::Fatal) | None => false,
    };

    if should_failover {
        let from = primary.ok_or_else(|| RouterError::NoEligibleProfile(rule.id.clone()))?;
        let to = fallback.ok_or_else(|| RouterError::AllProfilesExhausted(rule.id.clone()))?;
        if !keys.has_key(&to.key_ref) {
            return Err(RouterError::KeyRefMissing(to.key_ref.clone()));
        }
        let cause = match prior_failure {
            Some(DispatchFailure::Http429RateLimit) => "http_429_rate_limit",
            Some(DispatchFailure::Http5xxTransient) => "http_5xx_transient",
            Some(DispatchFailure::Timeout) => "timeout",
            _ => "network_unreachable",
        };
        return Ok(RouteDecision {
            profile: to.clone(),
            failover: Some(FailoverEvent {
                from_profile_id: from.id.clone(),
                to_profile_id: to.id.clone(),
                from_key_ref: from.key_ref.clone(),
                to_key_ref: to.key_ref.clone(),
                cause: cause.to_string(),
            }),
            budget_warning: check_soft_budget(to),
        });
    }

    let chosen = primary
        .or(fallback)
        .ok_or_else(|| RouterError::NoEligibleProfile(rule.id.clone()))?;
    if !keys.has_key(&chosen.key_ref) {
        return Err(RouterError::KeyRefMissing(chosen.key_ref.clone()));
    }

    Ok(RouteDecision {
        profile: chosen.clone(),
        failover: None,
        budget_warning: check_soft_budget(chosen),
    })
}

fn check_soft_budget(profile: &RouteProfile) -> Option<BudgetWarning> {
    let cap = profile.soft_budget_usd?;
    if cap <= 0.0 {
        return None;
    }
    let pct = ((profile.spent_usd / cap) * 100.0).round() as i64;
    if pct >= 80 {
        Some(BudgetWarning {
            profile_id: profile.id.clone(),
            key_ref: profile.key_ref.clone(),
            threshold_pct: pct.min(100) as u8,
        })
    } else {
        None
    }
}

/// Ensures keyring service name is referenced cleanly without dead_code warnings when feature off.
pub fn keyring_service_name() -> &'static str {
    KEYRING_SERVICE
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_profiles() -> Vec<RouteProfile> {
        vec![
            RouteProfile {
                id: "prof_paid".into(),
                provider: "provider_a".into(),
                model_id: "model-pro".into(),
                key_ref: "KEY_REF_1".into(),
                enabled: true,
                soft_budget_usd: Some(10.0),
                spent_usd: 8.5,
            },
            RouteProfile {
                id: "prof_free".into(),
                provider: "provider_b".into(),
                model_id: "model-lite".into(),
                key_ref: "KEY_REF_2".into(),
                enabled: true,
                soft_budget_usd: None,
                spent_usd: 0.0,
            },
        ]
    }

    #[test]
    fn selects_primary_and_warns_near_budget() {
        let mut keys = InMemoryKeyStore::default();
        keys.insert("KEY_REF_1", "placeholder-not-real-1");
        keys.insert("KEY_REF_2", "placeholder-not-real-2");
        let rule = RouteRule {
            id: "rule_default".into(),
            primary_profile_id: "prof_paid".into(),
            fallback_profile_id: Some("prof_free".into()),
            failover_on_429: true,
            failover_on_timeout: true,
            failover_on_server_error: true,
        };
        let decision = select_route(&rule, &sample_profiles(), &keys, None).unwrap();
        assert_eq!(decision.profile.key_ref, "KEY_REF_1");
        assert!(decision.failover.is_none());
        assert_eq!(decision.budget_warning.unwrap().threshold_pct, 85);
    }

    #[test]
    fn fails_over_on_http_429_without_leaking_keys() {
        let mut keys = InMemoryKeyStore::default();
        keys.insert("KEY_REF_1", "placeholder-not-real-1");
        keys.insert("KEY_REF_2", "placeholder-not-real-2");
        let rule = RouteRule {
            id: "rule_default".into(),
            primary_profile_id: "prof_paid".into(),
            fallback_profile_id: Some("prof_free".into()),
            failover_on_429: true,
            failover_on_timeout: true,
            failover_on_server_error: true,
        };
        let decision = select_route(
            &rule,
            &sample_profiles(),
            &keys,
            Some(DispatchFailure::Http429RateLimit),
        )
        .unwrap();
        assert_eq!(decision.profile.id, "prof_free");
        let fo = decision.failover.unwrap();
        assert_eq!(fo.from_key_ref, "KEY_REF_1");
        assert_eq!(fo.to_key_ref, "KEY_REF_2");
        assert_eq!(fo.cause, "http_429_rate_limit");
    }

    #[test]
    fn fails_over_on_http_5xx_without_leaking_keys() {
        let mut keys = InMemoryKeyStore::default();
        keys.insert("KEY_REF_1", "placeholder-not-real-1");
        keys.insert("KEY_REF_2", "placeholder-not-real-2");
        let rule = RouteRule {
            id: "rule_default".into(),
            primary_profile_id: "prof_paid".into(),
            fallback_profile_id: Some("prof_free".into()),
            failover_on_429: true,
            failover_on_timeout: true,
            failover_on_server_error: true,
        };
        let decision = select_route(
            &rule,
            &sample_profiles(),
            &keys,
            Some(DispatchFailure::Http5xxTransient),
        )
        .unwrap();
        assert_eq!(decision.profile.id, "prof_free");
        let fo = decision.failover.unwrap();
        assert_eq!(fo.from_key_ref, "KEY_REF_1");
        assert_eq!(fo.to_key_ref, "KEY_REF_2");
        assert_eq!(fo.cause, "http_5xx_transient");
    }

    #[test]
    fn does_not_failover_on_http_5xx_when_disabled() {
        let mut keys = InMemoryKeyStore::default();
        keys.insert("KEY_REF_1", "placeholder-not-real-1");
        keys.insert("KEY_REF_2", "placeholder-not-real-2");
        let rule = RouteRule {
            id: "rule_default".into(),
            primary_profile_id: "prof_paid".into(),
            fallback_profile_id: Some("prof_free".into()),
            failover_on_429: true,
            failover_on_timeout: true,
            failover_on_server_error: false,
        };
        let decision = select_route(
            &rule,
            &sample_profiles(),
            &keys,
            Some(DispatchFailure::Http5xxTransient),
        )
        .unwrap();
        // Should stay on primary when failover_on_server_error is false
        assert_eq!(decision.profile.id, "prof_paid");
        assert!(decision.failover.is_none());
    }
}
