//! Validation for opaque `key_ref` handles.
//!
//! A `key_ref` names a credential stored in the OS keyring (for example `KEY_REF_1`).
//! It must never be the credential itself, so anything that does not look like a
//! handle is rejected before it reaches the keyring or the UI's saved state.

/// Prefix every key_ref must start with.
pub const KEY_REF_PREFIX: &str = "KEY_REF_";

/// Longest key_ref accepted, including the prefix.
pub const KEY_REF_MAX_LEN: usize = 64;

/// Returns `Ok(())` when `key_ref` is a well-formed handle, or a short reason when it is not.
///
/// A handle is `KEY_REF_` followed by one or more of `A-Z`, `0-9` and `_`, at most
/// [`KEY_REF_MAX_LEN`] characters in total. Lower-case letters, whitespace, and
/// punctuation such as `-`, `/`, `+` or `=` are rejected, since they are typical of
/// real provider keys.
pub fn validate_key_ref(key_ref: &str) -> Result<(), &'static str> {
    if key_ref.len() > KEY_REF_MAX_LEN {
        return Err("key_ref is too long");
    }
    let Some(suffix) = key_ref.strip_prefix(KEY_REF_PREFIX) else {
        return Err("key_ref must start with KEY_REF_");
    };
    if suffix.is_empty() {
        return Err("key_ref needs a name after KEY_REF_");
    }
    if !suffix
        .bytes()
        .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_')
    {
        return Err("key_ref may only contain A-Z, 0-9 and _ (is this a real API key?)");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_handles() {
        for ok in ["KEY_REF_1", "KEY_REF_PAID_PRIMARY", "KEY_REF_42_B"] {
            assert_eq!(validate_key_ref(ok), Ok(()), "{ok}");
        }
    }

    #[test]
    fn rejects_values_that_look_like_api_keys() {
        for bad in [
            "sk-proj-abcdef1234567890",
            "AIzaSyD-example_value",
            "ghp_0123456789abcdef",
            "KEY_REF_sk-live-123",
            "KEY_REF_a",
            "KEY_REF_has space",
            "KEY_REF_abc/def==",
        ] {
            assert!(validate_key_ref(bad).is_err(), "{bad} should be rejected");
        }
    }

    #[test]
    fn rejects_missing_prefix_empty_name_and_overlong_values() {
        assert!(validate_key_ref("").is_err());
        assert!(validate_key_ref("KEY_REF_").is_err());
        assert!(validate_key_ref("PAID_1").is_err());
        let long = format!("KEY_REF_{}", "A".repeat(KEY_REF_MAX_LEN));
        assert!(validate_key_ref(&long).is_err());
    }
}
