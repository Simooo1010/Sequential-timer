# Build readiness — draft

Status: working draft, 7 November 2026. This document does not approve the specification, the dependencies, any external write or any release. It records decisions from the owner chat and research findings, and lists what is still missing before the first build step.

Facts below come from research agents that read public pages on 2026-11-07. Some pages were cached copies. Recheck each fact at the build step that uses it. `VERIFIED` means read from a primary source. `UNVERIFIED` means not confirmed.

## 1. Scope decision (owner, 7 November 2026)

- Everything stays free. Version 1 is for the owner's **personal use**. Public production is **on hold**.
- The Windows app is built and tested on the owner's own PC. No public Windows release.
- Public-product safeguards in `SPEC.md` (security, account deletion, legal pages) stay as the target for any later public release. They are not removed.
- Production merge and release still need separate written owner authorization.

## 2. Chosen stack (owner, 7 November 2026)

Vite + React + TypeScript single-page app and PWA. One static build is used by the web and by the Tauri 2 Windows shell. Server code lives only in small Vercel `/api` functions. Firebase (Spark plan) provides accounts and cloud records.

```mermaid
flowchart LR
  subgraph Build[One static build: dist/]
    UI[React app + timer engine + IndexedDB]
  end
  UI --> Web[Vercel: serves dist/ for the web]
  UI --> Win[Tauri 2: bundles dist/ for Windows]
  Web --> API[Vercel /api: AI call, account deletion]
  Win -->|absolute HTTPS URL| API
  UI -->|client SDK + rules| FB[Firebase Auth + Firestore, Spark]
  API --> AI[Groq / OpenRouter with the user's key]
```

This replaces the Next.js candidate in `IMPLEMENTATION-PROPOSAL.md`. The reason: Tauri bundles static files only, so Next.js would need two builds.

## 3. Dependency candidates (npm registry, 2026-11-07, nothing installed)

| Package | Latest | License | Note |
| --- | --- | --- | --- |
| vite | 8.3.6 | MIT | New major. Needs Node 20.19+ or 22.12+. |
| react, react-dom | 19.3.1 | MIT | |
| typescript | 7.0.2 | Apache-2.0 | New major. Check ESLint support. Fallback: an older stable major. |
| @tauri-apps/cli, @tauri-apps/api | 2.12.4 | Apache-2.0 OR MIT | 3.0 is alpha only. |
| firebase | 13.2.0 | Apache-2.0 | Client SDK. |
| firebase-admin | 14.5.0 | Apache-2.0 | Server only. Needs a secret on Vercel. Free-path status UNVERIFIED. |
| idb | 8.0.4 | ISC | Small IndexedDB wrapper. |
| vite-plugin-pwa | 2.0.0 | MIT | Depends on workbox-build. |
| workbox-build | 7.4.1 | MIT | Last release 2026-05-04. Slow. Transitive risk. |
| vitest | 5.1.0 | MIT | New major. |
| @playwright/test | 1.65.0 | Apache-2.0 | |
| i18next / react-i18next | 27.0.0 / 18.0.0 | MIT | Both published today. Consider the previous major. |
| eslint | 10.14.0 | MIT | New major. |
| zod | 4.6.7 | MIT | |
| @types/react, @types/react-dom | 19.3.0 | MIT | Added 2026-11-07 by owner approval (dev, type-only). |
| fake-indexeddb | 6.2.7 | Apache-2.0 | Added 2026-11-08 (coordinator approval, owner delegation). Dev-only: IndexedDB in Node unit tests. |
| @vitejs/plugin-react | 6.2.1 | MIT | Added 2026-11-08 (same). Dev-only, step 3. |
| eslint-plugin-react-hooks | 7.1.1 | MIT | Added 2026-11-08 (same). Dev-only, step 3. |
| react-router | 8.5.1 | MIT | Added 2026-11-08 by owner approval. Runtime, step 3. Peers React >= 19.2.7. |
| Unbounded, Inter (fonts) | n/a | SIL OFL 1.1 | VERIFIED. Bundle the files locally. Ship the license text. Do not use a font CDN in the Windows build. |

Not checked: licenses of transitive packages and Rust crates, `npm audit`. These need a lockfile and a scan (UNVERIFIED). No dependency is approved by this table.

**Compatibility test result (build step 2a, 2026-11-07): PASS** with the versions below, pinned in `package-lock.json`:

| Package | Pinned | Note |
| --- | --- | --- |
| vite | 8.3.6 | |
| vite-plugin-pwa | 2.0.0 | Builds `sw.js` (generateSW); not registered (`injectRegister: false`). The files ship in `dist/` (and in preview deployments) but are not active. Pulls workbox-build 7.4.1. |
| vitest | 5.1.0 | |
| typescript | 6.0.3 | **Fallback** from 7.0.2: typescript-eslint 8.72.1 needs TypeScript <6.1. Accepted by the owner, 2026-11-07. |
| eslint, @eslint/js, typescript-eslint | 10.14.0, 10.0.1, 8.72.1 | eslint family; flat config, `strictTypeChecked`. |
| i18next, react-i18next | 27.0.1, 18.0.0 | i18next 27.0.1 is a patch after the table above. |
| react, react-dom | 19.3.1 | Installed; not used until step 3. `@types/react` and `@types/react-dom` approved by the owner on 2026-11-07 (added in step 3 when React code starts). |
| zod, idb | 4.6.7, 8.0.4 | |
| @playwright/test | 1.65.0 | Its own Chromium revision is 1254; the cloud session has 1243 preinstalled, used through `PW_CHROMIUM_PATH`. CI installs the matching browser. |

Evidence: `npm run lint`, `npm run typecheck`, `npm test` (3 tests), `npm run build`, `npm run test:browser` (2 tests) all pass locally on Node 22.23.4.

**License scan (lockfile, 498 packages, 2026-11-07):** runtime packages (shipped): react, react-dom, scheduler, react-i18next, html-parse-stringify, i18next, zod (MIT), idb (ISC). Totals for all 498 packages: MIT 414, ISC 24, Apache-2.0 23, BSD 15, BlueOak-1.0.0 8, `(MIT OR CC0-1.0)` 1, MPL-2.0 12, CC-BY-4.0 1. The only licenses that are not permissive are, both build tools not shipped in `dist/`: `lightningcss` (MPL-2.0, Vite CSS tool, 12 packages incl. platform binaries) and `caniuse-lite` (CC-BY-4.0, browser data). Reported to the coordinator. Rust crate licenses: see the step 4a scan below.

**`npm audit` (2026-11-07):** runtime dependencies (`--omit=dev`): 0 vulnerabilities. All dependencies: 15 (2 low, 13 moderate), all in development tools: minimatch GHSA-g3hv-75wg-m249 (via eslint, typescript-eslint, workbox-build), glob GHSA-3g3m-2fjr-6pw4 and deepmerge GHSA-gcqx-w48m-w2h4 (via workbox-build). The only offered fixes are major downgrades (eslint 9, typescript-eslint 8.36, vite-plugin-pwa 1.1). Accepted for now: they run only on our own files at build time. Recheck at each step.

**Step 4a (2026-11-09): Tauri 2 pinned.** `@tauri-apps/cli` 2.12.4 (dev) and `@tauri-apps/api` 2.12.4 (runtime), both Apache-2.0 OR MIT, approved in the step 4 scope. Rust: `tauri` 2.12.5, `tauri-build` 2.7.4, `Cargo.lock` committed. No Tauri plugin.

**Rust crate license scan (step 4a, `cargo metadata` and `cargo tree`, read-only, 403 crates for all platforms incl. build tools):** permissive except: `cssparser`, `cssparser-macros`, `selectors`, `dtoa-short` (MPL-2.0; reached only through the `tauri-macros` proc-macro, so they run at build time and are **not** in the app binary) and `option-ext` 0.2.0 (MPL-2.0; via `dirs` in `tauri`, **shipped in the app binary**, unmodified). `r-efi` is MIT OR Apache-2.0 OR LGPL-2.1-or-later (MIT chosen; UEFI only, not used on Windows). 18 ICU crates use Unicode-3.0 (permissive). MPL-2.0 is file-level copyleft: unmodified use is allowed; a public release would need a license notice. Reported to the coordinator.

Original plan text: first task of build step 2 (before any feature): a short compatibility test of Vite 8, vite-plugin-pwa, Vitest, ESLint, TypeScript and the i18n packages. Pin exact versions in the lockfile. Record the result.

Dev machine needs for Tauri: Rust (MSVC toolchain), Microsoft C++ Build Tools, Node LTS. WebView2 is already on Windows 11. User PCs do not need Rust.

## 4. Provider findings

| Item | Finding | Status |
| --- | --- | --- |
| Firebase Spark | No payment info. Cloud Functions need Blaze, so do not use them. Over quota, the product stops until the next cycle. | VERIFIED |
| Firebase Auth limits | Verification email 1000/day, password reset 150/day, email-link sign-in 5/day (do not use), new accounts 100/hour per IP, 3000 daily active users. | VERIFIED |
| Firestore free quota | 1 GiB, 50k reads, 20k writes, 20k deletes per day, one free database. TTL, backups and restore need billing. Account deletion uses the delete quota. | VERIFIED |
| Client-side user deletion | `deleteUser()` works and needs a recent sign-in. Deleting own documents from the client was not checked. | VERIFIED (user), UNVERIFIED (documents) |
| Vercel Hobby | Functions: 300 s, 2 GB memory, 4.5 MB body, 1,000,000 calls per month. Personal and non-commercial use only. Over the limit, wait about 30 days, no charge. | VERIFIED |
| Vercel and the repo | Hobby cannot connect a repo owned by a Git organization. `Simooo1010` is a personal GitHub account (checked). | VERIFIED |
| Groq | Free tier exists. Exact free numbers and card need not confirmed. Inference is not retained by default and may be logged up to 30 days. Terms forbid resale or lease of account access. | PARTLY VERIFIED |
| OpenRouter | `:free` models: 20 requests per minute, 50 per day with under 10 credits ever bought. A negative balance gives an error even on free models. Prompts are not stored unless the user opts in. | VERIFIED |
| Own key used from a server | Not addressed in either provider's terms. One shared project key for all users risks Groq's resale rule. | UNVERIFIED |
| Apple sign-in | Probably needs a paid Apple Developer membership. Stays postponed. | UNVERIFIED |
| Google and Microsoft sign-in | Plan page says no-cost. Provider pages not opened. Owner cannot register the apps now, so these move to a later step. | UNVERIFIED |

## 5. Windows route — correction

`DEPENDENCY-REVIEW.md` and `ARCHITECTURE-AND-TEST-PLAN.md` assumed that the Microsoft Store signs the app (MSIX). The Tauri docs say otherwise (VERIFIED, source file in the tauri-docs repository, 2026-11-07):

- Tauri creates only EXE and MSI installers.
- The Store entry is an "EXE or MSI app" that links to an installer hosted elsewhere.
- That installer must be offline, handle auto-updates and be **code signed**.
- No free code-signing route is known. An unsigned installer gets a SmartScreen warning, and Smart App Control can block it. Never tell users to turn security off.
- A Store individual account has no registration fee, needs government ID and a selfie, and is meant for non-business use (VERIFIED).

Result: no public Windows release. This matches the owner decision above. For personal use, the owner runs the Windows app on their own PC. How an unsigned build runs on that PC is tested in build step 4. Research on free signing can happen later.

## 6. iPhone and Safari risks (test device: iPhone)

- Safari can delete site data (IndexedDB) after a period without use. It keeps data better for a web app added to the Home Screen. [UNVERIFIED: test on the real iPhone]
- Web notifications and sound on iOS have limits. Notifications may need the Home Screen app. [UNVERIFIED: test]
- Required in the design: a clear storage warning, export, and an "Add to Home Screen" hint. The timer must never promise a notification when the browser is closed.

## 7. Build order adjustments (proposal)

1. Vercel project link. Done 2026-11-07 (external write approved as B3; see `SPEC.md` section 6, step 1 record).
2. App foundation, local persistence, timer engine, **compatibility test first**.
3. Planning, focus, handoff, dashboard, history in English and Italian, light and dark.
4. Windows app for personal use (Tauri dev and local builds). No public release.
5. Accounts with **email/password only**, then opt-in sync, export, deletion.
6. AI planning with the user's own key (tested with owner accounts that have no payment method).
7. Later, when the owner can register the apps: Google and Microsoft sign-in.
8. Independent review, accessibility and device QA, security verification. Production stays on hold.

## 8. Owner checklist before "Spec approved"

| # | Item | Status |
| --- | --- | --- |
| 1 | Review the design artifacts (mockups and design system) | Approved 2026-11-07 |
| 2 | Accept the stack in section 2 | Decided 2026-11-07 |
| 3 | Accept the dependency candidates in section 3, after the compatibility test | Approved 2026-11-07 (B1); compatibility test in step 2 |
| 4 | Accept the scope decision in section 1 | Decided 2026-11-07 |
| 5 | Create the Firebase project (Spark plan, no billing) and the Vercel link | Vercel link done 2026-11-07 (step 1); Firebase before step 5 |
| 6 | Approve the exact external writes for build step 1 (Vercel project) | Approved 2026-11-07 (B3) |
| 7 | Confirm the open items in section 9 | Kept as open gates at approval, 2026-11-07 |
| 8 | Say "Spec approved" explicitly | Done 2026-11-07 |

## 9. Still open or unverified

- Own-key use from a server under Groq and OpenRouter terms; free-tier numbers for Groq; paid-fallback control.
- Whether Firestore rules allow safe self-deletion of a user's documents without Cloud Functions.
- Sign-in pop-ups or redirects inside the Windows WebView (needs a real test). The Windows app calls the Vercel URL, so CORS and origin checks are needed. The service worker must be off inside Tauri.
- Tombstone retention and stale-device reconciliation design for sync.
- Safari data eviction and notification behavior on the owner's iPhone.
- Transitive licenses and `npm audit`: done in step 2a (section 3). Owner accepted (2026-11-07) the dev-only licenses lightningcss (MPL-2.0) and caniuse-lite (CC-BY-4.0) and the dev-tool audit findings. Rule: recheck both at every step and report changes; report any runtime finding or new non-permissive license in shipped code at once. Rust crate licenses: step 4.
- Legal pages: a free app with accounts in the EU probably needs a privacy notice and a short storage notice. This is not legal advice and no primary source was read. Needed only before any public release.
- The handoff mockup fix (3:52 elapsed) and the design review.
