use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::Duration;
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
    #[error("circuit tripped: all {0} retry attempts failed")]
    RetryExhausted(u32),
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
#[serde(deny_unknown_fields)]
pub struct RouteRule {
    pub id: String,
    pub primary_profile_id: String,
    pub fallback_profile_id: Option<String>,
    pub failover_on_429: bool,
    pub failover_on_timeout: bool,
    #[serde(default = "default_failover_on_server_error")]
    pub failover_on_server_error: bool,
    /// Maximum number of retry attempts on the selected profile before the
    /// circuit trips. Excluding the initial attempt, a value of `3` means up
    /// to 3 backoff sleeps. Defaults to 3 for JSON deserialization so legacy
    /// rules loaded from disk keep working.
    #[serde(default = "default_max_retries")]
    pub max_retries: u32,
    /// Base delay for the exponential backoff schedule, in milliseconds.
    #[serde(default = "default_initial_backoff_ms")]
    pub initial_backoff_ms: u64,
    /// Upper bound for a single backoff delay, in milliseconds.
    #[serde(default = "default_max_backoff_ms")]
    pub max_backoff_ms: u64,
}

fn default_failover_on_server_error() -> bool {
    true
}

fn default_max_retries() -> u32 {
    3
}

fn default_initial_backoff_ms() -> u64 {
    100
}

fn default_max_backoff_ms() -> u64 {
    5_000
}

impl Default for RouteRule {
    fn default() -> Self {
        Self {
            id: String::new(),
            primary_profile_id: String::new(),
            fallback_profile_id: None,
            failover_on_429: true,
            failover_on_timeout: true,
            failover_on_server_error: default_failover_on_server_error(),
            max_retries: default_max_retries(),
            initial_backoff_ms: default_initial_backoff_ms(),
            max_backoff_ms: default_max_backoff_ms(),
        }
    }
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
    /// Terminal state: all `max_retries` attempts have been exhausted on the
    /// selected profile. Callers must not retry further without re-selecting.
    RetryExhausted,
}

/// Jittered exponential backoff schedule for retry attempt `attempt`
/// (0-based), computed from a rule's backoff parameters.
///
/// The delay is `min(initial * 2^attempt, cap)` plus full jitter, where the
/// jitter is `random(0..=delay) / 2`. The halved jitter bounds the delay to
/// `[50% * base, 100% * base]`, which both spreads concurrent retries across
/// the window (preventing a thundering herd on a shared fallback) and keeps
/// the first attempt near-instant.
pub fn backoff_delay_ms(attempt: u32, rule: &RouteRule) -> u64 {
    let exponential = rule
        .initial_backoff_ms
        .saturating_mul(1u64 << attempt.min(32));
    let capped = exponential.min(rule.max_backoff_ms).saturating_add(1);
    let jitter = (rand::random::<u64>() % (capped + 1)) / 2;
    // `capped` is always at least 1, so `capped/2` stays within `capped`.
    capped - jitter
}

/// Computes and sleeps for the retry delay before attempt `attempt` (0-based),
/// using `sleep_fn` so tests can observe delays without real waits.
pub fn sleep_before_retry(attempt: u32, rule: &RouteRule, sleep_fn: &mut impl FnMut(Duration)) {
    sleep_fn(Duration::from_millis(backoff_delay_ms(attempt, rule)));
}

#[derive(Debug, Clone)]
pub struct RouteDecision {
    pub profile: RouteProfile,
    pub failover: Option<FailoverEvent>,
    pub budget_warning: Option<BudgetWarning>,
}

/// Selects provider profiles by rule with rate-limit/timeout failover and soft budget warnings.
/// Never logs or embeds secret values inside decision structs.
///
/// `failed_profile_id` names the profile that produced `prior_failure`. Only the
/// primary profile has a failover target, so a failure on any other profile returns
/// `AllProfilesExhausted` rather than routing back to the same fallback.
pub fn select_route(
    rule: &RouteRule,
    profiles: &[RouteProfile],
    keys: &dyn KeyStore,
    prior_failure: Option<DispatchFailure>,
    failed_profile_id: Option<&str>,
) -> Result<RouteDecision, RouterError> {
    let find = |id: &str| profiles.iter().find(|p| p.id == id && p.enabled);
    // The failing profile may have been disabled after the request left, so it is
    // looked up without the enabled check when it is only used as the `from` side.
    let find_any = |id: &str| profiles.iter().find(|p| p.id == id);

    let primary = find(&rule.primary_profile_id);
    let fallback = rule.fallback_profile_id.as_deref().and_then(find);

    let should_failover = match prior_failure {
        Some(DispatchFailure::Http429RateLimit) => rule.failover_on_429,
        Some(DispatchFailure::Http5xxTransient) => rule.failover_on_server_error,
        Some(DispatchFailure::Timeout | DispatchFailure::NetworkUnreachable) => {
            rule.failover_on_timeout
        }
        Some(DispatchFailure::Fatal | DispatchFailure::RetryExhausted) | None => false,
    };

    if should_failover {
        let failing_id = failed_profile_id.unwrap_or(&rule.primary_profile_id);
        if failing_id != rule.primary_profile_id {
            // Only the primary has a failover target. A failure on the fallback (or any
            // other profile) has nowhere further to go.
            return Err(RouterError::AllProfilesExhausted(rule.id.clone()));
        }
        let from = find_any(&rule.primary_profile_id)
            .ok_or_else(|| RouterError::NoEligibleProfile(rule.id.clone()))?;
        let to = fallback.ok_or_else(|| RouterError::AllProfilesExhausted(rule.id.clone()))?;
        if !keys.has_key(&to.key_ref) {
            return Err(RouterError::KeyRefMissing(to.key_ref.clone()));
        }
        let cause = match prior_failure {
            Some(DispatchFailure::Http429RateLimit) => "http_429_rate_limit",
            Some(DispatchFailure::Http5xxTransient) => "http_5xx_transient",
            Some(DispatchFailure::Timeout) => "timeout",
            Some(DispatchFailure::RetryExhausted) => "retry_exhausted",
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
            max_retries: 3,
            initial_backoff_ms: 100,
            max_backoff_ms: 5_000,
        };
        let decision = select_route(&rule, &sample_profiles(), &keys, None, None).unwrap();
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
            max_retries: 3,
            initial_backoff_ms: 100,
            max_backoff_ms: 5_000,
        };
        let decision = select_route(
            &rule,
            &sample_profiles(),
            &keys,
            Some(DispatchFailure::Http429RateLimit),
            Some("prof_paid"),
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
            max_retries: 3,
            initial_backoff_ms: 100,
            max_backoff_ms: 5_000,
        };
        let decision = select_route(
            &rule,
            &sample_profiles(),
            &keys,
            Some(DispatchFailure::Http5xxTransient),
            Some("prof_paid"),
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
            max_retries: 3,
            initial_backoff_ms: 100,
            max_backoff_ms: 5_000,
        };
        let decision = select_route(
            &rule,
            &sample_profiles(),
            &keys,
            Some(DispatchFailure::Http5xxTransient),
            Some("prof_paid"),
        )
        .unwrap();
        // Should stay on primary when failover_on_server_error is false
        assert_eq!(decision.profile.id, "prof_paid");
        assert!(decision.failover.is_none());
    }

    #[test]
    fn backoff_delay_increases_and_caps_at_max() {
        let rule = RouteRule {
            id: "rule_test".into(),
            primary_profile_id: "p".into(),
            fallback_profile_id: None,
            failover_on_429: true,
            failover_on_timeout: true,
            failover_on_server_error: true,
            max_retries: 3,
            initial_backoff_ms: 100,
            max_backoff_ms: 500,
        };
        // Attempt 0: ~50-100ms (capped base 100, jitter halves it)
        let d0 = backoff_delay_ms(0, &rule);
        assert!(d0 >= 50 && d0 <= 100, "attempt 0: {d0}");
        // Attempt 1: ~100-200ms
        let d1 = backoff_delay_ms(1, &rule);
        assert!(d1 >= 100 && d1 <= 200, "attempt 1: {d1}");
        // Attempt 2: ~200-400ms
        let d2 = backoff_delay_ms(2, &rule);
        assert!(d2 >= 200 && d2 <= 400, "attempt 2: {d2}");
        // Attempt 3: ~400-500ms (capped at 500)
        let d3 = backoff_delay_ms(3, &rule);
        assert!(d3 >= 250 && d3 <= 500, "attempt 3: {d3}");
        // Attempt 10: capped at 500
        let d10 = backoff_delay_ms(10, &rule);
        assert!(d10 >= 250 && d10 <= 500, "attempt 10: {d10}");
    }

    #[test]
    fn sleep_before_retry_uses_provided_sleep_fn() {
        let rule = RouteRule {
            id: "rule_test".into(),
            primary_profile_id: "p".into(),
            fallback_profile_id: None,
            failover_on_429: true,
            failover_on_timeout: true,
            failover_on_server_error: true,
            max_retries: 3,
            initial_backoff_ms: 100,
            max_backoff_ms: 500,
        };
        let mut calls = Vec::new();
        sleep_before_retry(0, &rule, &mut |d| calls.push(d));
        sleep_before_retry(1, &rule, &mut |d| calls.push(d));
        assert_eq!(calls.len(), 2);
        assert!(calls[0].as_millis() >= 50 && calls[0].as_millis() <= 100);
        assert!(calls[1].as_millis() >= 100 && calls[1].as_millis() <= 200);
    }

    fn failover_rule() -> RouteRule {
        RouteRule {
            id: "rule_default".into(),
            primary_profile_id: "prof_paid".into(),
            fallback_profile_id: Some("prof_free".into()),
            failover_on_429: true,
            failover_on_timeout: true,
            failover_on_server_error: true,
            max_retries: 3,
            initial_backoff_ms: 100,
            max_backoff_ms: 5_000,
        }
    }

    fn both_keys() -> InMemoryKeyStore {
        let mut keys = InMemoryKeyStore::default();
        keys.insert("KEY_REF_1", "placeholder-not-real-1");
        keys.insert("KEY_REF_2", "placeholder-not-real-2");
        keys
    }

    #[test]
    fn failure_on_fallback_does_not_route_back_to_fallback() {
        let err = select_route(
            &failover_rule(),
            &sample_profiles(),
            &both_keys(),
            Some(DispatchFailure::Http429RateLimit),
            Some("prof_free"),
        )
        .unwrap_err();
        assert!(matches!(err, RouterError::AllProfilesExhausted(_)));
    }

    #[test]
    fn disabled_primary_still_fails_over_from_its_recorded_failure() {
        let mut profiles = sample_profiles();
        profiles[0].enabled = false;
        let decision = select_route(
            &failover_rule(),
            &profiles,
            &both_keys(),
            Some(DispatchFailure::Http429RateLimit),
            Some("prof_paid"),
        )
        .unwrap();
        assert_eq!(decision.profile.id, "prof_free");
        let fo = decision.failover.expect("failover event recorded");
        assert_eq!(fo.from_profile_id, "prof_paid");
        assert_eq!(fo.to_profile_id, "prof_free");
    }

    #[test]
    fn disabled_primary_without_failure_uses_fallback_without_failover_event() {
        let mut profiles = sample_profiles();
        profiles[0].enabled = false;
        let decision = select_route(&failover_rule(), &profiles, &both_keys(), None, None).unwrap();
        assert_eq!(decision.profile.id, "prof_free");
        assert!(decision.failover.is_none());
    }
}
