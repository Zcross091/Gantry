#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

const KEYRING_SERVICE: &str = "gantry.workbench";

use workbench_core::validate_key_ref;

/// Writes an API key directly into the OS keyring (macOS Keychain / Windows Credential Manager)
/// under an opaque `key_ref` handle so raw secrets never touch SQLite, config files, or IPC logs.
#[tauri::command]
fn keyring_set_key_ref(key_ref: String, secret_value: String) -> Result<(), String> {
    validate_key_ref(&key_ref).map_err(str::to_string)?;
    let entry = keyring::Entry::new(KEYRING_SERVICE, &key_ref).map_err(|e| e.to_string())?;
    entry.set_password(&secret_value).map_err(|e| e.to_string())
}

/// Checks whether a secret exists for `key_ref` without returning its value to the webview.
#[tauri::command]
fn keyring_has_key_ref(key_ref: String) -> bool {
    if validate_key_ref(&key_ref).is_err() {
        return false;
    }
    keyring::Entry::new(KEYRING_SERVICE, &key_ref)
        .and_then(|entry| entry.get_password())
        .is_ok()
}

/// Deletes a stored credential by opaque `key_ref`.
#[tauri::command]
fn keyring_delete_key_ref(key_ref: String) -> Result<(), String> {
    validate_key_ref(&key_ref).map_err(str::to_string)?;
    let entry = keyring::Entry::new(KEYRING_SERVICE, &key_ref).map_err(|e| e.to_string())?;
    entry.delete_credential().map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            keyring_set_key_ref,
            keyring_has_key_ref,
            keyring_delete_key_ref
        ])
        .run(tauri::generate_context!())
        .expect("error while running Gantry desktop shell");
}
