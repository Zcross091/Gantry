// Validation for opaque key_ref handles. Mirrors workbench_core::validate_key_ref in
// Rust, so the UI and the desktop keyring commands accept the same values.
//
// A key_ref names a credential in the OS keyring (for example KEY_REF_1). It must never
// be the credential itself, so values that do not match this rule are rejected rather
// than rewritten.

export const KEY_REF_PREFIX = 'KEY_REF_';
export const KEY_REF_MAX_LEN = 64;

/** Returns a short reason if `value` is not a valid key_ref, or null when it is valid. */
export function keyRefError(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length > KEY_REF_MAX_LEN) return 'key_ref is too long';
  if (!trimmed.startsWith(KEY_REF_PREFIX)) return 'key_ref must start with KEY_REF_';
  const suffix = trimmed.slice(KEY_REF_PREFIX.length);
  if (suffix.length === 0) return 'key_ref needs a name after KEY_REF_';
  if (!/^[A-Z0-9_]+$/.test(suffix)) {
    return 'key_ref may only contain A-Z, 0-9 and _ (is this a real API key?)';
  }
  return null;
}
