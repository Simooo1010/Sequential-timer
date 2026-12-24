# Windows download: how it works and how to publish

## What is automated
- Workflow `Windows release (draft)` (`.github/workflows/release.yml`) builds the unsigned NSIS installer, installs it silently on a clean Windows runner, starts it, attaches Playwright over WebView2 remote debugging, checks the window and Tauri runtime, runs a 1-minute session, checks Settings, then uninstalls silently.
- It creates a **draft** GitHub Release with `Step-Clock-setup.exe` and `SHA256SUMS.txt`. The file name never changes, so this address is stable after publishing:
  `https://github.com/Simooo1010/Sequential-timer/releases/latest/download/Step-Clock-setup.exe`
- The `push` trigger on the feature branch is temporary. After merge, run the workflow from the Actions tab (`workflow_dispatch`, tag must match `package.json`).

## What needs a person on a real PC
SmartScreen prompt wording, sounds and notifications in WebView2, the always-on-top compact window, Google login (not available in the desktop app: use email and password), real upgrade over an older install.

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
