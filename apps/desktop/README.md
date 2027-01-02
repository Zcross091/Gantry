# Gantry Desktop App (macOS & Windows)

Gantry is packaged as a native **Tauri 2** desktop application producing installable:

- **macOS:** `.dmg` disk image and `.app` bundle (Apple Silicon `arm64` & Intel `x64`, macOS 12+)
- **Windows:** `.msi` installer and `.exe` (NSIS) per-user installer (WebView2 bootstrapper enabled)

## Option 1 — Build Installers Automatically (Recommended)

Push a version tag (for example `v0.1.0`) or manually run the **Release Installers (macOS & Windows)** workflow in `.github/workflows/release.yml` on GitHub Actions. It compiles `workbench-daemon`, generates the full native icon set (including macOS `icon.icns`), builds the React UI, and attaches draft `.dmg`, `.app`, `.msi`, and `.exe` installers to the GitHub Release.

## Option 2 — Build Installers Locally

Prerequisites:
- Node.js 22+
- Rust stable (`rustc` / `cargo`)
- Tauri CLI v2: `cargo install tauri-cli --version "^2" --locked`
- **macOS:** Xcode Command Line Tools (`xcode-select --install`)
- **Windows:** Visual Studio C++ Build Tools & WebView2

From the repository root:

```bash
bun install
cargo tauri icon apps/desktop/src-tauri/icons/icon.png --output apps/desktop/src-tauri/icons
cargo build --release -p gantry-daemon
bun run desktop:build
```

Built installers are placed under `apps/desktop/src-tauri/target/release/bundle/`.

### Development

`tauri dev` loads `http://localhost:3000`, the port `bun run dev` serves on. Start the web dev server first, in one terminal:

```bash
bun install
bun run dev
```

Then, in a second terminal, start the desktop shell:

```bash
bun run desktop:dev
```

If the window stays blank, check that the first terminal is running.

## Secret Storage Boundary

`src-tauri/src/main.rs` exposes `keyring_set_key_ref`, `keyring_has_key_ref`, and `keyring_delete_key_ref` so API keys are written directly to **macOS Keychain** or **Windows Credential Manager** under opaque `key_ref` handles without touching SQLite, config files, or daemon IPC logs.

## Before Public Release

- Configure Apple Developer signing/notarization and Windows code-signing secrets in CI if distributing outside local dev machines.
- Complete the platform items listed under **Needs Verification** in `docs/architecture.md` (Windows named-pipe ACLs, macOS Unix socket permissions, detached daemon launch, process-group / Job Object teardown, live `portable-pty`, ACP agent binaries, and Godot `.godot` cache sharing).
