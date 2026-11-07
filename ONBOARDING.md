# ONBOARDING.md
Last updated: 2026-11-07 by Claude Code (Sonnet 5.5)

## Stack
- No code exists. The repository is docs-only (spec and design stage).
- Chosen by the owner on 2026-11-07 (dependencies not yet approved): Vite + React + TypeScript single-page app and PWA, Tauri 2 for Windows, Vercel Hobby `/api` functions, Firebase Spark (Auth, Firestore). See `docs/BUILD-READINESS.md`.
- `package.json` does not exist yet. Scope: personal use only, public production on hold. Test devices: Windows 11 PC and iPhone.
- Planned AI providers: Groq or OpenRouter, with the user's own key. [unverified: free route]
- Design tools: Figma file `dCXTpkeazgdIWOj0gYSwxm` (separate design chat). Typefaces: Unbounded Bold (display), Inter (support, license unverified).

## Entry points
- None. There is no application to start.
- Documents to read first: `AGENTS.md` → `MEMORY.md` → `docs/SPEC.md` → `DESIGN-SYSTEM.md` → `docs/APPROVAL-PACKAGE.md`.
- Other docs (read in the update): `docs/IMPLEMENTATION-PROPOSAL.md`, `docs/STEP-ONE-DRAFT.md`, `docs/DEPENDENCY-REVIEW.md`, `docs/SPEC-READINESS-REVIEW.md`, `docs/ARCHITECTURE-AND-TEST-PLAN.md`. `docs/design-review.html` was not read. [unverified]
- `docs/SPEC.md` section 5.4 is the current consolidated behavior proposal. Section 7 is the decision log.

## Configuration
- No env vars, config files, build tools, lint setup or CI exist.
- Workflow is governed by the external playbook `Simooo1010/claude-project-playbook` at commit `9eec0996a77b87fc35adc4530a67149ac833be05`. At each session: read its `AGENTS.md`, `docs/WORKFLOW.md`, owner guide and provider adapter, then run its preflight. Done on 2026-11-07: the pinned commit was checked out and its `AGENTS.md`, `docs/WORKFLOW.md`, `docs/HOW-TO-WORK-WITH-AGENTS.md` and `docs/PROVIDER-ADAPTERS.md` were read. Result: READY for spec work, BLOCKED for product code. A newer playbook commit exists (`e9abfef`, communication guidance only). Upgrading it is a recorded owner decision.
- Approval mode: Strict now. Autonomous only after the owner explicitly approves the completed spec. Production release needs separate authorization.
- Secrets: none in the repo. Keep it that way. Planned design: AI keys stored per account, encrypted at rest. [proposal, not built]
- Environment seen in the 2026-11-07 session: Node v22.23.4, npm 10.9.9, outbound network limited to allowed hosts (npm registry, PyPI, api.github.com reachable; example.com blocked). The setup-script output was not observable.

## Architecture (traced flow)
There is no code to trace. This is the intended product flow from `docs/SPEC.md` (decisions by the owner; design is a proposal).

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
- Tests: none yet. Test device: the owner's Windows PC. Mobile device if available.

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
- 2026-11-07: Spec approved by the owner (Autonomous mode). Stack is no longer a candidate list for the first step; see `docs/SPEC.md` sections 6 and 7. Product code can start at build step 1.
- 2026-11-07: Updated stack, scope and devices after the build readiness decisions (see `docs/BUILD-READINESS.md`).
- 2026-11-07: Updated after PR #5 merged. Read the five other docs and the pinned playbook. Added the decision-log results and open owner decision.
- 2026-11-07: First version. Written from `AGENTS.md`, `MEMORY.md`, `docs/SPEC.md`, `DESIGN-SYSTEM.md` and `docs/APPROVAL-PACKAGE.md`. The other docs and the pinned playbook were not read.
