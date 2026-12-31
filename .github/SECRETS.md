# GitHub Actions Secrets Configuration

This document lists the required and optional GitHub repository secrets for the Gantry CI/CD pipelines.

## Required Secrets (for all workflows)

| Secret Name | Description |
|-------------|-------------|
| `GITHUB_TOKEN` | Automatically provided by GitHub Actions; used for creating releases, uploading artifacts, etc. |

## Optional Secrets (for signed releases)

These secrets enable code signing and notarization. The release workflow will run without them but will produce **unsigned** installers. Add these to make distributable, trusted builds.

### macOS Code Signing & Notarization

| Secret Name | Description | How to Obtain |
|-------------|-------------|---------------|
| `APPLE_DEVELOPER_CERT` | Base64-encoded `.p12` export of your "Developer ID Application" certificate (includes private key) | In Keychain Access: File → Export → .p12 format → `base64 -i cert.p12` |
| `APPLE_DEVELOPER_CERT_PASSWORD` | Password used when exporting the `.p12` | The password you set during export |
| `APPLE_TEAM_ID` | Your 10-character Apple Developer Team ID | Apple Developer Portal → Membership |
| `APPLE_IDENTITY` | The exact signing identity name (e.g., "Developer ID Application: Your Name (TEAMID)") | `security find-identity -v -p codesigning` on a Mac with the cert installed |
| `APPLE_ID` | Your Apple ID email (used for notarization) | Your Apple Developer account email |
| `APPLE_PASSWORD` | App-specific password for notarization (NOT your Apple ID password) | Apple ID → Security → App-Specific Passwords → Generate |

### Windows Code Signing

| Secret Name | Description | How to Obtain |
|-------------|-------------|---------------|
| `WINDOWS_CERT` | Base64-encoded `.pfx` code signing certificate (includes private key) | Export from cert store or from your CA → `base64 -i cert.pfx` |
| `WINDOWS_CERT_PASSWORD` | Password for the `.pfx` file | The password set during export |
| `WINDOWS_CERT_THUMBPRINT` | SHA-1 thumbprint of the certificate | `certutil -store My` → find your cert → copy thumbprint |

## Adding Secrets

1. Go to your GitHub repository → **Settings** → **Secrets and variables** → **Actions**
2. Click **New repository secret**
3. Add each secret name and value exactly as listed above
4. For base64-encoded certificates, ensure the value is a single line (no newlines)

## Testing Without Secrets

The CI workflow (`ci.yml`) runs on every push/PR and requires **no secrets**.

The release workflow (`release.yml`) runs on:
- `workflow_dispatch` (manual trigger from Actions tab)
- Pushing a tag matching `v*` (e.g., `git tag v0.1.0 && git push origin v0.1.0`)

Without signing secrets, it will build and upload **unsigned** installers. This is fine for internal testing. Add secrets when you need to distribute to users.