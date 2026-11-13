# Architecture and acceptance plan — draft

Status: proposed, 7 November 2026. This describes intended boundaries and tests; it does not establish that any service, platform, build, security control, or design works. `SPEC.md` section 5.4 contains the consolidated product behavior. Approval and dependency selection are pending.

```mermaid
flowchart LR
  UI[Web or Windows interface] --> Engine[Local timer engine]
  Engine --> Local[Device-local records]
  UI -->|Optional sign-in and sync| Auth[Identity provider]
  UI -->|Authenticated sync| Data[Account-scoped cloud records]
  UI -->|User requests AI| API[Authenticated server endpoint]
  API --> Keys[Encrypted account credential]
  API --> AI[Approved free AI provider]
```

## Platform boundaries

- Proposed shared TypeScript/React client and timer engine. The web deployment can use separate server endpoints; the Windows Tauri bundle contains static frontend assets and uses a configured HTTPS endpoint for online features. It must not embed server credentials. Tauri's [Next.js guide](https://v2.tauri.app/start/frontend/nextjs/) requires a static export and states that server-based solutions are not supported in the bundled frontend; the guide identifies the Next.js version it covers. Test actual versions and desktop origins before selecting the stack.
- The browser must finish caching required resources before offline use is offered as ready. Browser storage may be cleared or evicted; provide export and a clear storage warning. Test offline startup after an actual successful cache and test storage failure. Windows local data must remain available without network or an account.
- Proposed Microsoft Store MSIX route: the website links to the Store listing after certification, rather than claiming a directly downloaded installer has Store trust. Microsoft describes [free Store signing for MSIX](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options) and [no-fee new onboarding through the specified entry point](https://learn.microsoft.com/en-us/windows/apps/publish/partner-center/open-a-developer-account?tabs=individual). Verify account eligibility, identity requirements, Tauri-to-MSIX packaging, certification, update behavior and installation on the owner's device. A Store path and an independently downloaded installer have different signing and update rules. Public Windows release remains blocked until the chosen path is tested. **Correction, 7 November 2026:** the MSIX assumption in this bullet does not hold for Tauri. Tauri creates only EXE and MSI installers, and a Store listing links to a code-signed installer hosted elsewhere. See `BUILD-READINESS.md` section 5. The owner decided on personal use and no public release.

## Data and trust boundaries

1. A guest uses device-local data. Signing in offers a copy of guest sequences and history; reject or postpone without deleting the originals. Store active sessions only on the originating device.
2. Account caches are scoped by account. A signed-out user sees the guest namespace; sign-in is needed to reopen an account namespace. This means a previously signed-out user who cannot authenticate offline cannot access that account cache. This is a proposed privacy/usability tradeoff for owner review; export before signing out provides an explicit portability path.
3. A protected server endpoint validates the identity token, audience, expiry, account state and allowed request before accessing account records or encrypted provider credentials. Cross-origin access is limited to configured web and desktop origins, but origin restrictions are not authentication. Use bounded payloads, rate limits and no secret-bearing logs. Validate proposed provider output as untrusted data before showing suggestions.
4. All updates carry a record ID and parent revision. Conflicting versions are retained until a user chooses. Deletions use tombstones; the exact retention and stale-client protocol must be demonstrated with the chosen backend before sync is enabled. No UI should suggest that these controls have been verified yet.
5. Account deletion is an idempotent, retryable server-side workflow with status visible while identity remains available. Disable further writes, delete credentials and records, then delete identity after cleanup can be confirmed. Document operational recovery if a failure occurs at each boundary. Verify actual provider-held retention and avoid promising irreversible deletion before its scope is known.

## Acceptance matrix

| Area | Required evidence before the related feature is released |
| --- | --- |
| Timer | Automated boundary tests for pause, skip, back, short activities, manual/automatic handoff, sleep/restart, clock changes and whole-plan elapsed; real Windows and supported browser observations. |
| Offline and import | Cache complete then disconnect; restart and run; exercise unavailable storage and import of valid, duplicate, conflicting, invalid, oversized and unsupported files. Verify all-or-nothing writes. |
| Accounts and sync | Two isolated accounts and two devices; verify access rules, sign-out, first-copy choice, retries, concurrent edits, edit versus delete and stale-client reconciliation. |
| Deletion and AI | Verify reauthentication, interrupted cleanup, status and credential removal; test cross-account isolation, request limits, secret handling, malicious provider output and free-only routing. Independent security review remains required. |
| UI and accessibility | Screenshots at agreed widths in both themes and languages, keyboard operation, focus, non-color cues, reduced motion and contrast. Record real device and browser versions. |
| Windows release | Confirm Store account and package eligibility, real install and update, user data preservation, offline operation and return from compact view. No public release without separate authorization. |

## Setup that needs the owner

The owner may need to complete provider identity verification, create or authorize specific non-production resources, set secrets in provider interfaces, and test the Windows PC and available mobile devices. No secret value belongs in chat or Git. No billing account, production resource, payment or deployment is authorized by this draft.

## Build step 2 test status (2026-11-08)

What runs where. `PENDING` items need the owner's real devices.

| Area | Node unit tests (Vitest) | Real browser (Playwright, Chromium only) | WebView2 (Windows app) | Safari on iPhone |
| --- | --- | --- | --- | --- |
| Data model and validation (`src/domain`) | Yes | No (pure logic) | Not needed | Not needed |
| Timer engine, handoff view, recovery, dashboard math (`src/engine`) | Yes, fake clock; seeded random-sequence test | No (pure logic) | PENDING: real sleep, restart and clock change (step 4) | PENDING: real sleep and clock change |
| Local persistence (`src/storage`, IndexedDB) | Yes, with `fake-indexeddb` (in-memory) | Yes: data survives a page reload; a second tab cannot start a second active session | PENDING (step 4) | PENDING: storage eviction, Home Screen app |
| Placeholder page, i18n detection | Yes | Yes: EN and IT, no service worker registered | PENDING | PENDING |

Not tested in step 2: a real crash during a transaction, storage quota errors, private browsing modes, Firefox and Edge.

## Step 3e activity-end alerts: test status and known gaps (2026-11-09)

| Area | Node unit tests | Real browser (Playwright, Chromium) | WebView2 (Windows app) | Safari on iPhone |
| --- | --- | --- | --- | --- |
| Alert decision (`shouldAlert`, `CrossingAlerts`: once per crossing, kept until stored) | Yes | Yes, with counting stubs for `AudioContext` and `Notification` | PENDING (step 4) | PENDING |
| Tone (WebAudio, one context started on the Start session click) | No | Stub only: real audio output is not checked | PENDING | PENDING: **owner check — does the tone play?** |
| Notification (Notification API, permission asked on Start session) | No | Stub only | PENDING | PENDING: only for a Home Screen web app (iOS 16.4+); a normal Safari tab may show none |

Known gaps for device QA:
- **S1 residual:** a device sleep shorter than 65 s can give one late alert when the app wakes. A longer sleep or a closed app gives none.
- **S2:** iPhone Safari plays audio only from a context started by a user gesture. The app starts it on the Start session click; this is not verified on a real iPhone. If the sound switch is turned on later during a session, the tone may stay silent until the next Start session.
- Background tabs: Chrome slows timers in hidden tabs (about once per minute after 5 minutes hidden). The alert can then come up to about a minute late. Not reproduced in tests.
- When one stored change passes several activities at once (automatic mode, for example after a long background delay), only one alert plays, for the first activity that finished.

## Step 4 Windows app: test status (2026-11-09)

| Area | Linux cloud session | Windows CI (`windows-latest`) | Owner's Windows PC (WebView2) |
| --- | --- | --- | --- |
| Rust shell compiles, clippy, Rust unit test (permission handler) | Yes | Yes (see the `Windows app` workflow logs) | Not needed |
| Unsigned NSIS and MSI installers are built | No | Yes (build only) | PENDING: install, start, SmartScreen behavior |
| Service worker off in the app | Chromium with a simulated Tauri global | No | PENDING |
| Compact view window commands | Chromium with a stub of the Tauri IPC bridge | No | PENDING: always on top, size, return to full app |
| Activity-end tone and notification | Web tests from step 3e only | No | PENDING: **does the tone play; does a Windows notification show?** |
| Offline start, data kept after reinstall | No | No | PENDING |

Known gaps: WebView2 may slow timers while the window is minimized or hidden (as in a background browser tab), so an alert can come late [UNVERIFIED]. Closing the compact window closes the app.
