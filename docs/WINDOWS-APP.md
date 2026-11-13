# Windows app — install and update (personal use)

Status: build step 4, 2026-11-09. For the owner's own Windows 11 PC only. There is **no public Windows release** (owner decision, 2026-11-07 and 2026-11-08). The installer is **not code signed**. Nothing in this guide was tested on a real Windows PC yet; every step is an owner check.

## What you get

- One Windows app, built with Tauri 2 from the same web build as the website. It works offline and without an account.
- Two installer types from the same build: `Sequential timer_<version>_x64-setup.exe` (NSIS, recommended) and `Sequential timer_<version>_x64_en-US.msi`.
- The app stores its data in its own WebView2 folder under your user profile (`%LOCALAPPDATA%\com.simooo1010.sequentialtimer`) [UNVERIFIED path]. The website and the app do **not** share data.

## Get the installer

1. On GitHub, open the repository, then **Actions** → **Windows app**.
2. The workflow runs on pull requests and on a manual start (**Run workflow**, choose `main`). It does not run on each push to `main`.
3. The run does not upload the installer yet (pending decision Q2). Until then, build it on your PC with `npm ci` and `npm run tauri build`; this needs Rust and the Microsoft C++ Build Tools.

## Install

1. Run the `-setup.exe` file.
2. Windows SmartScreen can show "Windows protected your PC", because the file is not signed. You built this file yourself from your own repository, so you can choose **More info** → **Run anyway** for this one file. Do **not** turn SmartScreen off.
3. If **Smart App Control** blocks the file, there is no safe per-file choice. Do **not** turn Smart App Control off. Tell the build session: an unsigned build cannot run on that PC, and we need another route (for example code signing, later).
4. Follow the installer. It installs for your Windows user only [UNVERIFIED default].
5. Start "Sequential timer" from the Start menu.

## Update

- There is no automatic update (no updater plugin; it would need a signing key and a hosted update file).
- To update, download the newer installer and run it. It replaces the old version. Your sequences and history stay, because the app identifier `com.simooo1010.sequentialtimer` does not change [UNVERIFIED: owner check].
- Settings → "About this app" shows the version number, so you can check which version runs.

## Uninstall

- Windows Settings → Apps → Installed apps → Sequential timer → Uninstall. The uninstaller may ask whether to delete the app data [UNVERIFIED]. Export your data first when export exists (build step 5).

## Owner checks (real PC)

1. Install with the `-setup.exe` → the app starts and shows Home.
2. Plan one 1-minute step and start → the countdown runs.
3. Press **Compact view** → a small window stays on top of other windows and shows the step, the countdown and Pause.
4. Press Pause, then Resume in the small window → the countdown stops and continues.
5. Press **Open full app** → the window returns to its old size and place.
6. Wait until the step reaches zero → you hear two short beeps and see a Windows notification [UNVERIFIED in WebView2].
7. Disconnect the network, close and restart the app → it still opens and the timer works.
8. Install the same or a newer installer again → your plan and history are still there.
9. Settings → About this app → the version matches the installer name.
