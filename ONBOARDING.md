# ONBOARDING.md
Last updated: 2026-11-07 by Claude Code (build step 2a)

## Stack
- Build step 2 (2026-11-07/08) created the foundation, data model, timer engine and local storage (no product screens yet). Foundation: Vite 8.3.6, TypeScript 6.0.3 (strict), Vitest 5.1.0, ESLint 10 + typescript-eslint, Playwright 1.65.0 (Chromium), i18next 27 (EN/IT), zod 4, idb 8, vite-plugin-pwa 2 (build check only), fake-indexeddb 6 (dev). React 19.3.1 is installed, not used yet. Exact versions: `package-lock.json`; details and fallback: `docs/BUILD-READINESS.md` section 3.
- Planned later: Tauri 2 (Windows, step 4), Firebase Spark (step 5), Vercel `/api` (steps 5-6). Scope: personal use, public production on hold. Test devices: Windows 11 PC and iPhone.
- Design: approved artifacts linked in `MEMORY.md`; `DESIGN-SYSTEM.md` holds the repo summary.

## Entry points
- `index.html` → `src/main.ts`: placeholder page (no product screens until step 3).
- `src/i18n/`: EN/IT message catalogs (including `validation.*` keys) and language detection.
- `src/domain/`: zod data model (sequences, drafts, sessions, visits) and validation.
- `src/engine/`: pure timer engine (`session.ts`), view model with handoff (`view.ts`), recovery choices (`recovery.ts`), dashboard math (`stats.ts`). No I/O; the clock is passed in.
- `src/storage/`: IndexedDB repositories with namespaces and the one-active-session rule; `commitResult` stores a change before the UI shows it.
- `tests/unit/` (Vitest, fake clock, fake-indexeddb), `tests/browser/` (Playwright; `harness/` pages are test-only, served by the Vite dev server).
- Documents to read first: `AGENTS.md` → `MEMORY.md` → `docs/SPEC.md` (sections 5.4, 6, 7) → `docs/BUILD-READINESS.md`.

## Configuration and commands
- Node 22 (`.nvmrc`, `engines`). `npm ci` then: `npm run dev`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:browser`.
- In the cloud session, browser tests need `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium` (preinstalled revision differs from Playwright's).
- CI: `.github/workflows/ci.yml` runs all gates on each PR. No secrets, no deployment.
- `vercel.json`: Vercel builds preview deployments only; production builds are skipped (see `docs/SPEC.md` section 6). No env vars. Secrets: none in the repo. Keep it that way.
- Workflow: playbook `Simooo1010/claude-project-playbook` at `9eec0996a77b87fc35adc4530a67149ac833be05`; run its preflight each session. Approval mode: Autonomous (spec approved 2026-11-07).

## Architecture (traced flow)
Code flow today: `index.html` → `src/main.ts` → `src/i18n` (placeholder text in EN/IT). Below is the intended product flow from `docs/SPEC.md` (decisions by the owner; design is a proposal).

```mermaid
flowchart LR
  G[Guest: plan on this device] --> T[Run timer locally]
  T --> H[Local history]
  H -->|user opts in at sign-in| S[Cloud sync]
  S -->|edit conflict| C[Keep both versions, user chooses]
  A[Signed-in user with own AI key] --> R[Review suggestions: add or replace]
  R --> G
```

Key behavior (owner decisions):
- Activities are work or break, with a name, duration and optional notes. Transitions are automatic or manual.
- Controls: pause, skip, back, end early. Early end saves a partial history record.
- The timer uses real elapsed time, also through sleep or app closure. Automatic mode advances through elapsed activities. Manual mode waits at the first finished one.
- Automatic mode shows a handoff screen in the last 10 seconds, with Pause.
- Dashboard: focus time, completed sessions, completed activities, daily/weekly chart, recent sessions.
- Windows only in v1 (no macOS). Web and Windows both work offline for the core timer. Windows has an always-on-top compact window.
- English and Italian. System light/dark mode.

Proposal, not approved: active sessions stay device-local; only saved sequences and completed history sync. On uncertain recovery, show a choice instead of silently applying elapsed time.

## Conventions
- No code conventions yet. Document conventions from `AGENTS.md`:
  - Write in simple technical English (about 80% ASD-STE100). Reply in the user's language.
  - Use diagrams (Mermaid, ASCII or tables). Label each as verified or proposal.
  - Never invent decisions, test results or approval.
  - Use the cheapest adequate model. Normally at most three concurrent subagents. No effort above High.
  - Independent review by someone other than the implementer. Dependencies need approval.
  - Sync local and GitHub only at verified checkpoints. Do not overwrite remote changes.
- Branch and PR flow: follow the playbook (branch, draft PR, checks). Recent history shows docs branches merged by PR (#1, #3).
- Docs style: `MEMORY.md` is a dated, short handoff log. `docs/SPEC.md` has a decision log table plus dated owner-decision paragraphs.
- Tests: Vitest unit tests in `tests/unit/`, Playwright browser tests in `tests/browser/`. Branches `step-2a-...`, commits `Step 2a: ...`, spec changes in `SPEC:` commits.

## Open questions / unverified
- Whether the environment setup script ran.
- Whether `git clone` and `git fetch` from github.com work through the proxy (github.com root returned HTTP 400; api.github.com returned 200).
- Spec approval: the owner's "I approve" replies (2026-11-06, 2026-11-07) were recorded as approval of the work shown only. The completed spec and dependencies are not approved.
- `docs/APPROVAL-PACKAGE.md` says the package is "not ready". Known gaps:
  - Mobile, dark, account, sync, AI-error, compact-window and installer designs are missing or not reviewed.
  - The automatic handoff mockup shows 4 minutes actual time with 8 seconds left on a 4-minute activity.
  - `docs/design-review.html` was never visually checked.
- Free Windows signing and distribution (Microsoft Store MSIX is a candidate). Public Windows release is held until verified.
- Apple sign-in is postponed if no free route exists.
- Free-tier limits and terms for all candidate services. Provider backup retention and deletion timing.
- Timer bounds are now proposed in `docs/SPEC.md` section 5.4 (1 s to 24 h, 100 activities). Clock-change detection and import duplicate matching still need tests. [unverified]
- Resolved on 2026-11-07 (decision log): closed-app recovery asks the user. The AI rule is recorded (build and test with owner accounts that have no payment method, cost notice, free default, AI off until verified).
- Decided on 2026-11-07: after sign-out, cached account data needs sign-in to open again. Export is offered before sign-out (`docs/SPEC.md` section 7).
- Design artifacts: a separate session builds mockups and a design system as Claude Artifacts (session `session_01HZz1nUr9CTrAxPew4BTB9c`). Results are not yet known.

## Changelog
- 2026-11-08: Build steps 2b to 2d: data model, timer engine, local persistence.
- 2026-11-07: Build step 2a: foundation, commands, CI and preview-only Vercel builds.
- 2026-11-07: Spec approved by the owner (Autonomous mode). Stack is no longer a candidate list for the first step; see `docs/SPEC.md` sections 6 and 7. Product code can start at build step 1.
- 2026-11-07: Updated stack, scope and devices after the build readiness decisions (see `docs/BUILD-READINESS.md`).
- 2026-11-07: Updated after PR #5 merged. Read the five other docs and the pinned playbook. Added the decision-log results and open owner decision.
- 2026-11-07: First version. Written from `AGENTS.md`, `MEMORY.md`, `docs/SPEC.md`, `DESIGN-SYSTEM.md` and `docs/APPROVAL-PACKAGE.md`. The other docs and the pinned playbook were not read.
