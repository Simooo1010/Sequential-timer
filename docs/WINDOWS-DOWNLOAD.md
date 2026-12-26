# Windows download: how it works and how to publish

## What is automated
- Workflow `Windows release (draft)` (`.github/workflows/release.yml`) builds the unsigned NSIS installer, installs it silently on a clean Windows runner, starts it, attaches Playwright over WebView2 remote debugging, checks the window and Tauri runtime, runs a 1-minute session, checks Settings, then uninstalls silently.
- It creates a **draft** GitHub Release with `Step-Clock-setup.exe` and `SHA256SUMS.txt`. The file name never changes, so this address is stable after publishing:
  `https://github.com/Simooo1010/Sequential-timer/releases/latest/download/Step-Clock-setup.exe`
- The `push` trigger on the feature branch is temporary. After merge, run the workflow from the Actions tab (`workflow_dispatch`, tag must match `package.json`).

## What needs a person on a real PC
SmartScreen prompt wording, sounds and notifications in WebView2, the always-on-top compact window, a real Google sign-in in the system browser, a real in-app update.

## Publish (one step after OK)
1. Open the draft release, check the files, press Publish.
2. In `public/download/release.json` set `published` to `true` and fill `version` and `sha256` (from `SHA256SUMS.txt`). Merge. Until then the download page shows "coming soon" and has no dead link.

## Free ways to remove the SmartScreen warning (checked 2026-12-24)
| Option | Cost | Needs | Fit |
|-|-|-|-|
| SignPath Foundation | Free | An OSI-approved open-source licence (this repo has **none yet**: the owner must choose one), public repo, builds on GitHub Actions, an application | Best fit for the NSIS `.exe` |
| Microsoft Store (MSIX) | Free account, no fee | Ship an MSIX; Store signs it. Tauri 2 does not produce MSIX out of the box, so extra work | Later |
| Certum open-source certificate | From about 25 EUR | Licence, identity check | Not free |
| Reputation | Free | Many downloads over time | Warning fades slowly |

## Name and app identifier (decided 2026-12-24)
- Product name **Step Clock**, binary `step-clock.exe`, installer `Step-Clock-setup.exe`, window title "Step Clock". All in `src-tauri/tauri.conf.json`; the release workflow and download pages only repeat the installer file name.
- Identifier `com.simooo1010.stepclock`, chosen before the first public release. It names the data folder (`%LOCALAPPDATA%\com.simooo1010.stepclock`) and the install identity, so **never change it after release**: people would lose saved plans and get a second copy of the app. The old personal build (`com.simooo1010.sequentialtimer`) is a separate app with separate data: export from it first (Settings, Data).
- A later display-name change only needs `productName` and `title`; keep `identifier` and `mainBinaryName`-based update paths as they are.

## Releasing a new version (checked 2026-12-24)
1. Bump the version in `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` (a unit test checks they agree).
2. Run workflow `Windows release (draft)` with the tag, for example `v0.1.1`. It refuses to run if that release is already public, so it can never change files of a published version. It also tests an upgrade: install the previous version label, save a sequence, install the new one over it, check the data and the version.
3. Test the draft on a PC, then publish it and update `public/download/release.json` (version, sha256, sizeMb) in the same step.

## Accounts in the Windows app (0.2.0)
- Email and password work as on the website, with the same Firebase project. The public web config is built into the app (`src/account/config.ts`, `DESKTOP_FIREBASE_OPTIONS`); the website keeps using its Vercel variables.
- Google sign-in: Google does not allow its sign-in inside an embedded web view, so the app opens the system browser on `https://stepclock.vercel.app/#/desktop-signin?port=...&state=...`. After Google sign-in that page sends the Google ID token to a one-time listener on `127.0.0.1` (random port, closed after one answer). The app checks `state` and calls `signInWithCredential`. No new Google OAuth client and no secret are involved. Rust side: `browser_sign_in` in `src-tauri/src/lib.rs`.
- The AI key stays on the PC in the Windows app, even when signed in (the key sealing runs on the website's server).
- Sync, delete account and export work as on the web (Firestore directly).

## In-app updates (0.2.0)
- The app checks `https://github.com/Simooo1010/Sequential-timer/releases/latest/download/latest.json` at start (after 15 s), every 6 hours, and when the person presses **Check for updates** in Settings. GitHub "latest" ignores drafts, so a draft is never offered.
- The update is the same NSIS installer, signed with the update key (Tauri minisign key, not a Windows code-signing certificate). Installing never runs during a session; "Later" hides the notice for one day.
- Secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` must exist in the repository. **Keep a backup of the private key**: if it is lost, installed apps cannot accept any later update, and people must reinstall by hand once.
- The release workflow tests a real in-app update (old build to new build against a fake local server, saved data kept) and writes `latest.json` into the draft release. Publishing the release is what makes the update available.
- Windows installed before 0.2.0 (0.1.x) have no updater: they install 0.2.0 by hand once.
