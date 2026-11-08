# Sequential timer — product specification (draft)

**Status:** Approved by the owner for implementation on 2026-11-07, in Autonomous mode, with the scope, limits and open gates recorded in section 6 and in the decision log (section 7). Public production stays on hold. Several feasibility items are still unverified and remain gates (see `docs/BUILD-READINESS.md` section 9).

**Owner acknowledgement, 2026-11-06:** The owner replied “Yes, I approve” after being told the specification remained incomplete and that the remaining work needed to be completed before explicit approval. Record this as approval of the current direction; it does not establish that the remaining requirements, dependencies, security design, designs and acceptance criteria are complete. Implementation remains gated on approval of the completed spec.

**Owner acknowledgement, 2026-11-07:** After being shown draft PR #3 and told the package was not ready for approval, the owner replied “I do approve the work.” This records approval of the work presented; it does not establish that the outstanding design and feasibility work is complete or that the completed specification and dependencies have been approved for implementation.

## 1. Goal

Help people maintain focus by planning a sequence of small, clearly named activities with specified durations. During a sequence, make the current activity and countdown prominent so the user knows what to do now and can move through the planned work with less interruption. The product is inspired by Focus Sprints, not a guarantee of increased productivity.

## 2. Agreed direction

- Support sequences of activities and optional breaks, with automatic or manual transition modes.
- Display the current activity and countdown prominently, with previous and next activities minimally visible. Distinguish work from breaks.
- Offer a website and an installable Windows experience, usable offline and online. macOS is excluded from version 1.
- Store previous timers and related data, with accounts and synchronization between local and cloud data when online.
- Let users describe a sequence in natural language for AI-assisted creation. Explore free Groq or OpenRouter options; version 1 does not include offline AI. A possible later integration would use the user's own local model. Provider capabilities, pricing, privacy and feasibility require verification.
- Explore a database alternative to Supabase; no provider is selected.
- Light-mode visual direction: ivory background, bold red and orange details, bold sans-serif typography. A separate design chat is developing a design system and Figma mockups.

## 3. Data and integration scope

The owner intends accounts, synchronization, history, backups, and account-linked AI provider keys. Guest data stays locally until the user chooses to sign in and sync; account deletion removes cloud data while preserving Windows-local data unless separately selected. The precise entities, retention, permitted external resources and writes, security architecture, provider configuration, and privacy requirements remain to be specified before implementation. No external data writes are currently authorized by this draft.

## 4. Open product decisions

Reconcile the decision log below into detailed acceptance criteria, including supported OS and browser versions; timer edge cases, editing and recovery; sync and import conflict handling; AI key security and provider behavior; accessibility; mobile and dark-mode designs; data retention and deletion; dependencies, hosting and free-tier limits; installer signing and updates; test devices; and success criteria. Review material unresolved choices with the owner rather than treating proposed behavior as approved.

## 5. Build order

**Status, 2026-11-07:** the spec is approved (section 7). Build steps follow the proposed adjusted order in `docs/BUILD-READINESS.md` section 7 (a proposal, not separately approved; the coordinator names each next step). Each step still requires its own preflight, branch, applicable checks and draft PR. The original list below is kept for history.

1. Create the requested Vercel project and connect the target GitHub repository, subject to verified free-plan eligibility and configuration permissions.
2. Establish the approved application foundation and local persistence, then implement and test the offline sequence and timer logic.
3. Build the responsive planning, focus, handoff, dashboard and history experiences in English and Italian, including light and dark themes.
4. Add Windows packaging, compact window, installation and update experience; hold public Windows release if the free trusted-signing and safe-installation gate is not satisfied.
5. Add approved accounts, opt-in local-data sync and conflict resolution, export/restore and deletion.
6. Add signed-in AI planning using account-linked user-supplied keys and approved online providers.
7. Complete independent review, accessibility and device QA, security verification and separate production authorization.

The implementation order may need adjustment after architecture and provider feasibility are verified. A step is not permission to use an unapproved dependency or write to an unapproved external resource.

## 5.1 Acceptance criteria captured so far

**Reading note, 7 November 2026:** The bullets in this section record owner direction. Section 5.4 gives the more precise proposed behavior for review, including the uncertainty after closure. Earlier statements about automatic recovery do not prove that an offline clock change can be detected. No proposal in section 5.4 is approved or tested.

- A guest can create and run a sequence locally on Windows and in the browser; after the first web visit the core timer should work offline, subject to verified browser limitations. A planning draft survives closing the app through local autosave.
- Running timers use elapsed real time through sleep and closure. Automatic mode advances across elapsed activities and shows a completion summary if the entire sequence has elapsed. Manual mode waits at the first finished activity.
- Running sessions offer pause, skip, back and early end. Future activities can be edited and reordered. Skip is recorded and follows the chosen transition mode. Early end saves a partial history record.
- Returning to an unfinished activity defaults to resuming its remaining time, with restart available. A revisited finished activity at zero waits for an explicit add-time, restart or continue choice.
- A user may export and import sequences and history. Import adds to existing data and avoids matching duplicates where possible; exact matching and validation remain open.
- An account is optional for the core timer. Signing in offers to sync guest sequences and history. Sync conflicts preserve both versions for the user to resolve. Account deletion removes cloud data and preserves Windows-local data unless separately selected for deletion.
- AI is online-only in version 1, requires sign-in and a user-provided, account-linked provider key, and offers review before suggestions are added or replace a plan. Provider, key security, failure behavior and cost limits need verification.
- The website supports desktop and mobile, offers a Windows download, and follows system light/dark mode. Windows includes an always-on-top compact view showing activity, countdown, pause/resume and a return control. Both experiences support English and Italian.
- Activity-end sound and notifications default on where permissions allow, with separate controls. When online services reach limits, affected features explain the problem and the local timer remains usable.

These are a consolidation of owner direction, not a complete or approved specification. Definitions of time, metrics, limits, error handling and device acceptance remain open.

## 5.2 Proposed defaults for owner review

The owner delegated routine remaining choices to the agent on 2026-11-06. The following are recommendations, not verified provider capabilities or spec approval. Revisit any that prove infeasible, affect security or contradict an owner decision.

- Keep active sessions device-local, even when signed in; synchronize completed session records and saved sequences, not live timer control. Retain saved sequences and history until the user deletes them or their account, subject to a documented provider backup-retention limit. Allow deletion of individual records after confirmation.
- Warn before saving an AI key and before generating if the provider account could incur charges. Offer only models presented as free by the selected provider where this can be verified, and only after the availability gate in section 5.4 and the 2026-11-07 decision below are met, but never guarantee that a user's provider account cannot incur charges. Show provider, model and a privacy notice before sending a prompt; never transmit prompts or keys before an explicit user action. Permit key replacement and removal; do not include keys in exports, logs or analytics.
- Use a versioned, validated JSON backup containing sequences and history, with stable record identifiers for duplicate detection. Preserve existing records; report duplicates and invalid records before import. Reject invalid files without partial changes. Ask the user before importing; never treat a backup as executable code.
- A plan has named work or break activities, positive durations, optional notes and a chosen transition mode. Allow creating, editing, deleting and reordering draft and saved activities. Preserve the original scheduled duration and record actual focus time separately. A session snapshots its plan so later edits to saved sequences do not rewrite prior history. Bounds, precision and input validation must be finalized with the selected architecture and recorded before implementation.
- Count completed activities only when they finish, not when skipped. Count a session as completed only when it reaches its end without ending early, even if some activities were skipped (aligned with section 5.4; the earlier wording said "final activity finishes", which was unclear for a skipped final activity); early-ended sessions remain in history but do not count as completed. Dashboard focus time uses actual unpaused work time and excludes breaks. The daily/weekly chart groups activity by the user's local date; label the selected period clearly.
- If a running activity has ten seconds or less remaining, show the automatic handoff immediately. If there is no next activity, show completion at zero. A pause freezes the countdown and resuming continues it. Manual mode waits at zero; automatic mode advances at zero. The app must recover from crashes without silently discarding the saved plan or history. A clock discrepancy requires a warning and user choice; define detection and recoverable choices during technical design.
- Sound and notification controls default on, but browser/OS permission is requested in context and denial does not block the timer. Notifications cannot be promised while the app is closed or the computer is asleep; on return, show the resulting state and do not fabricate alerts.
- Prefer accessible keyboard operation, visible focus, text labels in addition to color, reduced-motion support and WCAG 2.2 AA as the proposed accessibility target. Test both themes and English/Italian across agreed desktop and mobile sizes; the owner tests the real Windows device and a mobile device if available. Record exact browser/OS versions before release.
- Account security must include verified email for password accounts, password reset, secure sessions, rate-limiting, authorization checks for each user's data, encryption in transit and encryption at rest for provider keys, no secret values in logs, and explicit reauthentication and confirmation before deletion. Exact services, key-management design, retention and deletion of backups require security review and feasibility verification before approval for implementation. Do not promise zero risk.
- Windows updates must come from a verified trusted source, preserve user data and present an explicit install choice. Do not instruct users to disable security controls. Public Windows distribution remains blocked unless a free trustworthy signing/distribution route and safe installation are verified. Free plans are subject to quotas and terms; no paid plan, credential or payment commitment is authorized.

## 5.3 Outstanding specification and release work

Working draft, 7 November 2026: see [step-one behavior and design review](STEP-ONE-DRAFT.md) for proposed recovery, sync, deletion, AI and screen-state contracts. These proposals do not establish feasibility, complete visual designs or approval. Where earlier summaries suggest uninterrupted automatic recovery after a closed-app clock change, the draft explicitly offers a choice because elapsed time may be uncertain.

See the [dependency and cost review](DEPENDENCY-REVIEW.md) for current public-documentation findings and remaining account-specific gates. A potentially free Microsoft Store MSIX path warrants verification; it is not evidence of a verified Windows release.

- Review [implementation proposal](IMPLEMENTATION-PROPOSAL.md), including the proposed stack, data and security architecture, behavioral limits and acceptance criteria. Obtain dependency approval and verify account-specific free eligibility, OAuth, exact external resources and write scope before the relevant steps. The proposal is not evidence that those checks have passed.
- Complete mobile and dark-mode designs, compact window and installer flows, account/sync/error states, accessibility review and owner design review. The separate design chat may be editing Figma; coordinate before overlapping changes.
- Review and validate the proposed timer, recovery, sync and import rules in the implementation proposal. Establish provider-specific backup retention/deletion timing and actual supported/tested browser and OS versions.
- Define a free, safe update and Windows signing/distribution route; test installation, recovery and updates on the owner's Windows PC. Verify authenticated providers using authorized disposable accounts and data. Complete independent review, security checks, visual/device QA, and obtain separate production authorization.

Until these items are resolved and the complete spec is explicitly approved by the owner, the project remains in specification/design. Neither the delegated routine choices nor a request for a new build chat constitutes spec approval.

## 5.4 Consolidated behavior proposal for review

These choices combine the implementation and step-one drafts. They are proposed under the owner's delegation, not provider verification or spec approval. Where historical decision-log wording differs, this section describes the proposed resolution; the history remains intact.

### Timer and history

- A sequence has 1–100 ordered activities. Each activity has a plain-text name of 1–120 characters, an optional note of up to 2,000 characters, a work/break type and a duration of 1 second to 24 hours in whole seconds. Default transition mode is manual. The app saves drafts locally and snapshots the plan at session start.
- A device has at most one active session. Other devices can run independent sessions; live session control is not synchronized. Store each state transition locally and atomically. Pausing freezes elapsed session time. Editing or reordering upcoming activities changes the session snapshot, not completed visits or the saved sequence.
- Automatic mode advances at zero and shows the handoff for the last ten seconds when a next activity exists. A shorter activity enters handoff immediately. Manual mode waits at zero for Start next. Skipping records the visit as skipped; automatic mode advances immediately and manual mode waits. Ending early records a partial session.
- Returning to an unfinished activity defaults to its remaining time and offers restart. A completed activity revisited at zero waits for Add time, Restart or Continue to next. Restart creates a new visit without erasing earlier history. Focus time is actual unpaused work time, excluding breaks. Completed-activity counts exclude skips and breaks; a session reaching its end counts as completed even if activities were skipped.
- While a trustworthy elapsed-time source exists, reconcile from elapsed time rather than display ticks. After closure or an unreliable elapsed-time measurement, present the estimated time away and explain that clock changes may make it wrong. Offer Apply estimated time or Resume from last saved state. Applying the estimate advances automatic mode through elapsed activities, or stops manual mode at the first zero. A paused session remains paused. The app cannot guarantee detection of clock changes while closed. Test sleep, restart and clock behavior per platform before release.

**Implementation details (build steps 2c and 2d, routine choices under the owner's delegation):**
- Back from a running or paused activity goes to the previous activity. From the manual transition view (after zero or Skip), Back returns to the activity that just finished or was skipped.
- Moving forward into an activity left unfinished (by Back or Skip) resumes its remaining time; a completed activity waits at 00:00 as a revisit (see the review rules below).
- Add time while running or paused extends the current visit; while waiting it starts a new visit (added time only at 00:00, remaining plus added time after a Skip).
- Completed activities count each work (focus) activity once per session; breaks never count (owner decision, 2026-11-08). Focus time per day counts on the local date a visit started (a visit is not split at midnight).
- Times are epoch milliseconds; visits store allotted and actual unpaused time in milliseconds. If the clock moves backward, an end time is never earlier than its start time.
- Local storage: one IndexedDB database per installation; every record carries its namespace (`guest` or `account:<id>`); one active session per installation (pointer written in the same transaction); a session change is committed before the UI shows it; records are validated when read and written, and damaged records are listed (`invalidIds`, including damaged session records via `sessions.listAll()`), not deleted. A damaged active session no longer blocks a new session: `start` and `commit` replace an unreadable record instead of failing. Session commits use a storage revision (compare-and-swap), so a change computed from an old state, for example in a second tab, is rejected.

**Engine rules from the step 2c review (2026-11-08):**
- Moving forward into an activity that was already completed (after several Back actions) is treated as a revisit: it waits at 00:00 for Add time, Restart or Continue to next. Confirmed by the owner on 2026-11-08.
- Add time after a Skip gives the skipped activity's remaining time plus the added time; at 00:00 after a finished or revisited activity it gives only the added time.
- The handoff "actual time" is the total unpaused time over all visits of that activity in the session (a restarted activity can show more than its planned time). Confirmed by the owner on 2026-11-08.
- If the clock is behind the last trustworthy time, the estimate of time away is 0 and both recovery choices keep the time already counted.
- Recovery after closure uses a "last seen" time that the app saves regularly while open, not the time of the last command.
- Dashboard totals count finished sessions (completed or ended early) only.
- Open for step 3 (review nit N6): in automatic mode the next activity can be one that was already completed (after Back); the handoff then names it as next, but at zero the session waits at 00:00 as a revisit. Step 3 hides the automatic handoff or labels it as a revisit in that case.

### Local data, backup and sync

- Guest data and each account's cached data use separate local namespaces. First sign-in offers to copy guest sequences and history; declining leaves guest data in place. Signing out stops sync and returns to the guest namespace. Access to cached account data requires signing in to that account; account data is not silently transferred to another account.
- Export saved sequences and history as versioned JSON, excluding credentials and active sessions. Import validates the entire file before changing data, previews counts, rejects unsupported versions and files over 10 MiB, and adds records atomically. Matching ID and content is a duplicate; matching ID with different content is preserved with a new ID and flagged. Failure leaves existing records intact.
- Synchronize only authenticated account-owned saved sequences and completed or early-ended history. Stable IDs, revisions and conditional updates prevent silent overwrites. Preserve concurrent edits and edit-versus-delete conflicts until the user chooses a version, keeps both, or confirms deletion. Retry interrupted uploads idempotently. Tombstones and stale-device reconciliation need a provider-supported retention design before sync implementation; expired devices must not silently resurrect deleted data.

### Account deletion and AI

- Account deletion requires recent identity verification and explicit confirmation. Stop new sync, delete cloud credentials and records through retryable operations, and remove identity only when cleanup can reliably finish. Show pending or failed status until verified. Preserve local Windows data unless separately selected for deletion; offer a separate browser-local choice. Publish only verified backup and log retention periods.
- AI is online, optional and user initiated. A signed-in user supplies a provider key; show provider, model and privacy/cost information before a prompt is sent. Suggestions require review before Add or Replace. Never include keys in exports, logs or client bundles. Use reviewed server-side authenticated encryption and authorization; a server-held master key is not end-to-end encryption.
- Do not attach billing or require paid services. Keep AI unavailable until its free path, paid-fallback controls, privacy and key handling have been verified. The local timer and manual planning remain available if online services or quotas fail.

### Acceptance and release gates

- Verify the timer math, pause/skip/revisit, clock uncertainty and history with meaningful automated tests and real-device sleep/restart checks. Verify import atomicity, account isolation, conflict preservation, retry, deletion, key isolation and quota errors using approved disposable resources.
- Target current stable Chrome and Edge on the owner's Windows PC, plus current stable Chrome on Android and Safari on iOS where real devices are available. Record actual versions. Test 320, 375, 768, 1200 and 1440 CSS-pixel layouts, both themes and both languages, keyboard focus, reduced motion and WCAG 2.2 AA. Unavailable real-device checks stay pending.
- The proposed stack and provider plans remain candidates. Owner approval of the completed spec and dependencies precedes product code. Production requires separate authorization, independent review and all applicable QA. The free trusted Windows distribution route and account-specific provider behavior remain unverified.

## 5.5 Build readiness (2026-11-07)

See [build readiness](BUILD-READINESS.md) for the chosen stack, dependency candidates, provider findings, the corrected Windows route, iPhone risks, the adjusted build order and the owner checklist. In short:

- Version 1 is for personal use. Public production is on hold. The public-product safeguards stay as the target for a later public release.
- Sign-in starts with email/password. Google and Microsoft sign-in come later. Apple sign-in stays postponed.
- The Microsoft Store route needs a code-signed EXE/MSI installer for Tauri. No free signing route is known. This corrects `DEPENDENCY-REVIEW.md` and `ARCHITECTURE-AND-TEST-PLAN.md`.
- None of this approves the completed spec or any dependency.

## 6. Workflow settings

- Playbook: `https://github.com/Simooo1010/claude-project-playbook`, commit `9eec0996a77b87fc35adc4530a67149ac833be05`.
- Approval mode: **Autonomous**, from 2026-11-07 (owner approved the completed specification in chat). Autonomous does not waive tests, independent review, dependency approval or production authorization.
- Owner: Simooo1010 (GitHub name, recorded 2026-11-07).
- Test devices: owner's Windows 11 PC and an iPhone (Safari on iOS). No Android device. Supported themes and sizes: see sections 5.2 and 5.4.
- Stack: Vite, React and TypeScript single-page app and PWA; Tauri 2 for Windows; Vercel `/api` functions; Firebase Spark (see `BUILD-READINESS.md`). Hosting: Vercel Hobby. Dependencies: the approved list below. Commands (build step 2, Node 22): `npm ci`, `npm run dev`, `npm run lint`, `npm run typecheck`, `npm test` (Vitest unit tests, including IndexedDB via fake-indexeddb), `npm run build` (typecheck + Vite build), `npm run test:browser` (build, then Playwright on Chromium against `vite preview` and the Vite dev server for test-only harness pages; in the cloud session add `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium`). CI runs all of them on each PR (`.github/workflows/ci.yml`).
- External write scope: only the build step 1 write below was approved, and it is now used (see the step 1 record). Since 2026-11-07 it includes the Git preview deployments triggered by branch pushes, behind Vercel Authentication (owner confirmation, decision log). No other external write is approved.
- Production merge/release: owner authorization is required, except for this written delegation. **Delegation:** approver Simooo1010; date 2026-11-07; scope: merging a build-step pull request into `main`; conditions: the PR is a draft first, lint, build and unit tests pass (where they exist), the independent review gate passes (a separate agent session that did not write the code), no test is skipped or disabled, the PR touches only the approved step, and the step's hand-off is posted. This delegation does not cover public production, a public Windows release, new external writes, new dependencies, or billing. Those need separate approval.
- Design: the approved design artifacts are linked in `MEMORY.md` (mockups and design system). `DESIGN-SYSTEM.md` holds the repo summary.
- Approved dependency list: the candidates in `docs/BUILD-READINESS.md` section 3, with exact versions pinned after the compatibility test in build step 2. A package outside that list needs new approval. Added by owner approval on 2026-11-07: `@types/react` and `@types/react-dom` (dev, type-only, MIT). Added by coordinator approval under owner delegation on 2026-11-08: `fake-indexeddb` (Apache-2.0), `@vitejs/plugin-react`, `eslint-plugin-react-hooks` (MIT), dev-only. Added by owner approval on 2026-11-08: `react-router` 8.5.1 (MIT, runtime). No chart package: the dashboard chart is hand-built SVG.
- **Owner decisions, 2026-11-08 (confirmed by the owner in the coordinator chat, "Yes i confirm"):**
  - Dev-only packages: the coordinator may approve a new dev-only package with an MIT, ISC, Apache-2.0 or BSD license that is never shipped in `dist/`. The coordinator reports each approval to the owner afterwards. Runtime packages and any other license still need owner approval.
  - Firebase: project ID `sequential-timer-3e8b8` (Spark plan, no billing, Analytics off, Email/Password sign-in on, Firestore in production mode, one web app registered). In build step 5, build sessions may deploy Firestore security rules and indexes and configure Email/Password authentication on this one project only. No other Firebase project, no billing, no other external write. The public web config goes only into step 5 code or environment configuration, not into these docs.
  - Windows build: a GitHub Actions workflow may build an unsigned Windows installer for the owner's personal use, on free GitHub Actions minutes only. No code signing and no public release.
  - `firebase-tools` is approved as a dev-only package for the local Firebase emulator. Tests make no real cloud writes.
  - The work-window schedule stays unchanged.
- Approved external write (build step 1 only): one Vercel Hobby project linked to `Simooo1010/Sequential-timer`, with no environment variables, no custom domain, no billing and no team change.
- **Step 1 record (2026-11-07):** Vercel project `sequential-timer`, ID `prj_wQG3QAo8ZoE5cH3lgCrmt2tCNo6i`, team "Simone DR's projects" (`team_7cA5Y1PcLGxH0Rcb6HXHzwHx`), linked to `Simooo1010/Sequential-timer`. Production branch `main`: confirmed by the owner in the Vercel dashboard, 2026-11-07 (owner message in chat: "Yes, I checked, and it is like this.", verified by the coordinator in the reviewer session transcript; the exact question text was seen only as the reviewer's summary; a second confirmation, "Yes I confirm", was also reported by the step 1 build session, not checked by the coordinator). Created with the Vercel MCP `create_git_project`, `deploy: false`, after PR #14 put `vercel.json` (`ignoreCommand: "exit 0"`) on `main`. Checked right after creation with the Vercel MCP: 0 deployments, 0 environment variables, no custom domain (only the default alias `sequential-timer-ruby.vercel.app`, Vercel Authentication on for all deployments except custom domains), no framework, build or output overrides set by the agent. Plan: Hobby, confirmed by the owner in the Vercel dashboard, 2026-11-07 (owner message in chat: "Yes, I checked, and it is like this.", verified by the coordinator in the reviewer session transcript; the exact question text was seen only as the reviewer's summary; a second confirmation, "Yes I confirm", was also reported by the step 1 build session, not checked by the coordinator). (Earlier note: the API returns no plan field to this token and the billing API returned "costs_not_found".) First Git deployment (push of branch `step-1-record`): `dpl_HBTNuNgv1Q6D5ZhkyyQWLst141tm`, state CANCELED, so the build was ignored and no page was published. The API lists its target as `production` although the branch is not `main`; not explained, and a reason to check the production branch setting. Every deployment checked (as of commit `1fdaed8`: 2, commits `56765ca` and `1fdaed8`) is CANCELED; none is READY. Each later push adds another ignored deployment.
- **Rule (updated in build step 2a):** `vercel.json` stays. Its `ignoreCommand` is `if [ "$VERCEL_ENV" = "preview" ]; then exit 1; else exit 0; fi`: Vercel builds Git **preview** deployments (branch pushes) and skips **production** builds and any build where `VERCEL_ENV` is not `preview` (for example, if system environment variables are not exposed). Source: Vercel docs, `vercel.com/docs/project-configuration/vercel-json` (exit 1 builds, exit 0 skips) and Vercel KB "How do I use the Ignored Build Step field on Vercel?" (`VERCEL_ENV` in the command; needs "Automatically Expose System Environment Variables"), read 2026-11-07. Preview deployments stay behind Vercel Authentication (read-only check 2026-11-07: `ssoProtection` enabled, `all_except_custom_domains`). Still no Vercel CLI or API deployment and no manual "Redeploy". Removing `vercel.json` or allowing production builds needs owner approval of public production. Production branch: `main`, confirmed by the owner (see the step 1 record); read-only API evidence is consistent with it (the merge of PR #15 on `main` is the only later deployment with target `production`; later `step-1-record` pushes have target `null`, i.e. preview). The very first deployment of the project (`step-1-record`, `dpl_HBTNuNgv1Q6D5ZhkyyQWLst141tm`) has target `production`; still unexplained, possibly first-deployment behavior [UNVERIFIED].

## 7. Decision log

| Date | Decision | By |
| --- | --- | --- |
| 2026-11-06 | Adopt the pinned external playbook for this project. | Owner |
| 2026-11-06 | Use Autonomous mode after all project details are defined and the spec is approved. | Owner |
| 2026-11-06 | Design both functionality and UI before implementation; build a separate design system and Figma mockups. | Owner |
| 2026-11-07 | After app closure or an unreliable clock, recovery shows the estimated time away and lets the user choose "Apply estimated time" or "Resume from last saved state". It does not apply elapsed time automatically. This qualifies the earlier automatic-recovery wording. | Owner (answer in chat) |
| 2026-11-07 | AI rule (owner approved the plan that contains it, and confirmed that the owner's own provider accounts have no payment method): build and test AI with owner accounts that have no payment method; ship with a cost notice and a free-model default; keep AI off until a test shows no paid fallback. The notice stays because other users may have billing on their own provider accounts. | Owner (plan approval in chat) |
| 2026-11-07 | PR #5 (spec consolidation, section 5.4 and `docs/ARCHITECTURE-AND-TEST-PLAN.md`) merged at the owner's request. This does not approve the completed spec or the dependencies. | Owner |
| 2026-11-07 | Version 1 is Windows only. Earlier "Windows and Mac" wording is historical. The design artifacts (mockups and design system) are built as Claude Artifacts, because the Figma MCP is rate limited. | Owner |
| 2026-11-07 | Stack: Vite, React and TypeScript single-page app and PWA (one static build for web and Windows), Tauri 2, Vercel `/api` functions, Firebase Spark. This replaces the Next.js candidate. | Owner (chat) |
| 2026-11-07 | Test devices: Windows 11 PC and iPhone. Owner can set up Firebase and Vercel only for now. | Owner (chat) |
| 2026-11-07 | Sign-in order: email/password first. Google and Microsoft sign-in later. Apple stays postponed. | Owner (chat) |
| 2026-11-07 | Everything stays free and for the owner's personal use. Public production is on hold, including the public Windows release. The Store route needs a code-signed installer (verified in the Tauri docs). | Owner (chat) |
| 2026-11-07 | Owner name recorded as the GitHub name Simooo1010. | Owner (chat) |
| 2026-11-07 | Design artifacts (mockups board and design system) approved after the owner tried them: "mockups are great, I tried them, I approve everything". This includes the proposals they show: dark palette, Store listing as the proposed Windows route, Manual as default transition, Apple sign-in shown disabled, and the contrast fixes. Real-device checks on the iPhone and an independent review of the artifacts are still open. | Owner (chat) |
| 2026-11-07 | Checklist answers B1 to B5 approved (`docs/APPROVAL-CHECKLIST.md`): dependency candidate list; one Vercel Hobby project link as the only step 1 external write; merge of step PRs into `main` under the delegation in section 6; independent review by a separate agent session. Chosen option: "Designs + B1 to B5 + 'Spec approved'". | Owner (chat) |
| 2026-11-07 | **Spec approved** for implementation, in Autonomous mode. The owner chose the option "Designs + B1 to B5 + 'Spec approved'" in chat. Open gates stay: unverified provider facts, Store route feasibility, sign-in inside the Windows WebView, Safari storage and notifications on the iPhone, transitive license scan, independent review, real-device QA. Public production stays on hold. | Owner (chat) |
| 2026-11-07 | Each build step runs in a new session. The coordinator starts the next session after the previous step's hand-off. | Owner (chat) |
| 2026-11-07 | Step 1 adds `vercel.json` that skips builds so docs are not published; step 2 removes it. The file sets `ignoreCommand` to `exit 0`. Vercel ignores the build when this command exits with 0 and builds when it exits with 1 (source: Vercel docs, `vercel.com/docs/project-configuration/vercel-json`, read 2026-11-07). | Owner (chat) |
| 2026-11-07 | `vercel.json` now skips production builds only; removing it needs owner approval of public production. Preview builds run (behind Vercel Authentication). This replaces the earlier plan that step 2 deletes the file. | Coordinator instruction to the step 2 build session ("preview deployments from branch pushes are expected side effects of the approved project link; they must stay behind Vercel Authentication"). Owner confirmation that the delegation covers built preview pages: requested by the coordinator. |
| 2026-11-07 | Owner approved @types/react and @types/react-dom, 2026-11-07, chat (relayed by the coordinator). `@vitejs/plugin-react` and `eslint-plugin-react-hooks` deferred to step 3. TypeScript 6.0.3 fallback accepted. | Owner (chat) |
| 2026-11-07 | Vercel plan Hobby and Production Branch `main` confirmed by the owner in the Vercel dashboard (chat). That the ignore step does not stop CLI/API deployments stays UNVERIFIED. | Owner (chat) |
| 2026-11-07 | Owner confirmed 2026-11-07: preview builds behind Vercel Authentication are OK; production builds stay skipped; the approved step 1 external write now includes the preview deployments triggered by branch pushes. No CLI/API deployment and no manual Redeploy. | Owner (chat, relayed by the coordinator) |
| 2026-11-07 | Owner accepted the dev-only licenses lightningcss (MPL-2.0) and caniuse-lite (CC-BY-4.0), not shipped in `dist/`, and the dev-tool `npm audit` findings (2 low, 13 moderate; only major downgrades as fixes). Recheck the license scan and audit at every step and report changes; report any runtime finding or new non-permissive license in shipped code at once. | Owner (chat, relayed by the coordinator) |
| 2026-11-08 | Owner delegated the package choice to the coordinator; coordinator approved these three: fake-indexeddb 6.2.7, @vitejs/plugin-react 6.2.1, eslint-plugin-react-hooks 7.1.1 (dev-only, exact versions pinned by the lockfile). License note: fake-indexeddb is Apache-2.0; the other two are MIT. | Owner delegation, coordinator approval |
| 2026-11-08 | Moving forward into an activity completed earlier (after Back) is a revisit: it waits at 00:00 for Add time, Restart or Continue to next. | Owner (chat, relayed by the coordinator) |
| 2026-11-08 | Handoff actual time = total unpaused time over all visits of that activity in the session. | Owner (chat, relayed by the coordinator) |
| 2026-11-08 | New dependency approved: react-router 8.5.1 (MIT; peers React >= 19.2.7, project has 19.3.1), exact version pinned by the lockfile. | Owner (chat, relayed by the coordinator) |
| 2026-11-08 | Dashboard daily/weekly chart: hand-built SVG, no chart package. | Owner (chat, relayed by the coordinator) |
| 2026-11-08 | Step 3a routine choices: (1) hash routes (`createHashRouter`), so no server rewrite is needed (`vercel.json` unchanged) and the later Tauri build works from local files; (2) `@vitejs/plugin-react` 6.2.1 not installed: npm cannot resolve its optional peer chain (@rolldown/plugin-babel -> @babel/core 8) with vite-plugin-pwa's @babel/core 7, and Vite 8 compiles TSX without it (only dev Fast Refresh is lost); (3) fonts: Unbounded 700 and Inter 400-700 woff2 files (latin, latin-ext) copied from the @fontsource 5.3.0 tarballs as static files, not as an npm dependency; OFL 1.1 texts ship in `/licenses/`; (4) device preferences (language override, sound, notifications) are saved in localStorage, validated with zod, with defaults when storage is blocked. | Agent (step 3a, delegated routine choices) |
| 2026-11-08 | Carry-over from the PR #20 review (S2): the PWA precache lists only HTML, JS and CSS. When a later step registers the service worker, add `woff2` to the Workbox `globPatterns` (or equivalent), so an offline start uses the bundled fonts. Not active now: no service worker is registered (a browser test checks this). | Independent review, recorded by the agent |
| 2026-11-08 | Completed activities exclude breaks | Owner (chat, relayed by the coordinator) |
| 2026-11-08 | Coordinator may approve dev-only MIT/ISC/Apache-2.0/BSD packages not shipped in `dist/`, and reports each to the owner afterwards. Runtime packages still need the owner. | Owner (confirmed in the coordinator chat) |
| 2026-11-08 | Firebase project `sequential-timer-3e8b8` (Spark, no billing). Step 5 build sessions may deploy Firestore rules and indexes and configure Email/Password auth on this project only. | Owner (confirmed in the coordinator chat) |
| 2026-11-08 | A GitHub Actions workflow may build the unsigned Windows installer for personal use (free minutes, no signing, no public release). | Owner (confirmed in the coordinator chat) |
| 2026-11-08 | `firebase-tools` approved as a dev-only package for the local emulator; tests make no real cloud writes. | Owner (confirmed in the coordinator chat) |
| 2026-11-08 | Work-window schedule unchanged. | Owner (confirmed in the coordinator chat) |
| 2026-11-07 | Step 2a toolchain: TypeScript 6.0.3 instead of 7.0.2 (typescript-eslint 8.72.1 supports TypeScript <6.1 only; previous major of the same package, as the fallback rule allows). Lint uses `typescript-eslint` and `@eslint/js` (eslint family). | Agent (fallback rule) |

**Owner decision, 2026-11-07:** After sign-out, cached account data can only be opened by signing in again (`docs/ARCHITECTURE-AND-TEST-PLAN.md`). There is no offline access to that cache without authentication. The app offers export before sign-out. The owner chose this proposed option in chat.

Design decision, 2026-11-06: the owner selected Unbounded Bold for prominent display typography and approved the vivid red direction. The saturated orange treatment remains under review. This does not approve the product spec.

Design decision, 2026-11-06: the owner chose the centered-list planning direction and requested AI assistance integrated into the planning screen. Exact AI and manual editing flows remain to be specified and approved.

Design decision, 2026-11-06: when AI suggestions are ready and a plan already exists, offer both adding the suggestions to the current plan and replacing that plan. The exact interaction details remain to be designed.

Owner decisions, 2026-11-06: launch to a dashboard with a New session action, saved sequences, and focus-session data. In manual mode, zero leads to a transition view with details of the finished and next activities and a Start next button. Provide pause, skip, go back, and end-early controls. Maintain session history and allow saving a past session as a reusable sequence. Dashboard metrics, control effects, draft persistence and retention remain open.

Owner decisions, 2026-11-06: dashboard includes focus time, completed sessions, completed activities, daily/weekly chart and recent sessions. The handoff shows the finished activity's name, planned duration, actual time and completed/skipped status, and all available details for the next activity. In automatic mode show the handoff during the current activity's last ten seconds, then advance. Going back should be flexible; specific options and defaults remain unresolved.

Owner decisions, 2026-11-06: follow the device system setting automatically for light/dark mode. Activities can have optional descriptions or notes. In automatic mode the handoff replaces the focus screen during the last ten seconds, retains the countdown, and provides Pause. Going back offers resume remaining time or restart the full timer; the owner wants both options available even for a finished activity. A later owner decision specifies the waiting behavior at zero.

Owner decision, 2026-11-06: when returning to a finished activity, offer both returning at 00:00 and adding extra time, as well as restarting its full timer. A later owner decision specifies the waiting behavior at zero.

Owner decision, 2026-11-06: on returning to a finished activity at 00:00, the timer waits for an explicit user choice: add time, restart, or continue to the next activity.

Owner direction, 2026-11-06: the online platform should provide a way to download the product as a real Windows or Mac program. Packaging, supported versions, distribution, signing, updates and exact download experience remain to be defined. After the detailed specification is complete and explicitly approved, the owner intends autonomous implementation, verification and testing. The intended first implementation step is to create a Vercel project through the connector and connect the repository; this does not waive dependency, production, independent review or release gates.

Owner decision, 2026-11-06: the installed Windows and Mac apps should support the core timer locally and offline without requiring an account. Signing in enables synchronization; exact sync behavior remains to be specified.

Owner direction, 2026-11-06: the desktop app should offer an application-built picture-in-picture experience rather than relying on a native picture-in-picture feature. Its content, controls, placement, always-on-top behavior and supported operating-system details remain to be designed with the owner.

Owner decisions, 2026-11-06: the custom desktop compact view is a floating window that stays above other applications and displays the current activity, countdown, pause/resume, and a control to return to the full app. Placement and other controls remain open.

Owner decision, 2026-11-06: a running timer continues counting elapsed real time during computer sleep and app closure. Recovery, automatic transitions across multiple elapsed activities, notifications, and clock-change handling remain to be specified.

Owner decision, 2026-11-06: when offline edits conflict during sync, preserve both versions and let the user decide. The conflict-resolution interface and behavior for other data types remain open.

Owner direction, 2026-11-06: version 1 offers online AI only, using free models from Groq or OpenRouter, subject to verifying availability, terms, costs, privacy and feasibility. Manual sequence creation remains available offline. Offline AI is excluded from version 1. A later optional integration may let users connect their own local model; the product does not provide that model, and integration options remain to be defined.

Owner decisions, 2026-11-06: when time elapses while the user is away, automatic mode advances through elapsed activities and shows the current activity on return; manual mode stops at the first finished activity and waits for the user. Provide a sound and desktop notification when an activity finishes, with separate options to disable each. Notification behavior when the computer is asleep or the application is closed remains to be specified and checked against platform capabilities.

Owner confirmation, 2026-11-06: the Windows PC used for development is a test device. Its supported OS version and a Mac test device or verification arrangement remain to be established.

Owner decisions, 2026-11-06: version 1 includes Windows and excludes macOS because the owner has no Mac for testing. The earlier Windows-and-Mac download direction is superseded for version 1. Offer functional email/password, Google, Microsoft and Apple sign-in, subject to the necessary provider accounts and configuration. Users can export their data and delete their account and data. Online AI uses the user's own provider API key. Exact export format, deletion scope and timing, key storage and provider setup remain to be specified and verified.

Owner decisions, 2026-11-06: the website should offer the same product experience as the Windows app and provide a visible Windows download. Design and verify the complete download and installer journey to a high standard; packaging, signing, updating and platform-specific limitations remain to be resolved. On sign-in, offer to synchronize sequences and history created locally before sign-in. Deleting an account removes cloud data while preserving Windows-local data unless the user also chooses local deletion. AI provider keys are associated with the user's account. The owner requests security safeguards suitable for a public product; define, review and test the protections, including secure key handling and account/data access, before approval and release. Key architecture, recovery, consent and exact parity across platform-specific features remain open.

Owner decision, 2026-11-06: the web timer can be used without an account, with data stored in that browser until the user chooses to sign in. Offer to synchronize existing browser-local sequences and history on sign-in. Browser storage persistence and offline capabilities require explicit specification and verification.

Owner decisions, 2026-11-06: after the website has been opened once, its core timer should work offline in that browser, subject to browser storage and caching limitations. The Windows app should check for updates and offer installation while preserving user data. The project must be built and operated completely free; provider limits, signing and distribution feasibility must be verified and any unavoidable costs or incompatibilities brought to the owner before commitments. If an entire automatic sequence elapses while the app is closed or asleep, mark it complete and show its summary on reopening. AI requires sign-in because provider keys are account-linked; core timer and manual planning do not require an account.

Owner decisions, 2026-11-06: the product is non-commercial. If no free Apple sign-in route is available, postpone Apple sign-in and use email/password, Google and Microsoft in version 1. If no free trusted Windows signing route is available, continue Windows development but hold its public release until installation can be verified safely; the web app can still be offered. These decisions do not establish that free services, signing or release are feasible; investigate and verify their terms, limits and setup before approval and release.

Owner decisions, 2026-11-06: version 1 supports desktop and mobile browsers. Ending a session early saves a partial history entry with elapsed time and completed or skipped activities, marked as ended early. Users can export sequences and history to a downloadable file and import it to restore them; format and conflict behavior remain open. If a free service reaches its usage limit, temporarily stop affected online features with a clear message while keeping the local timer functional.

Owner decisions, 2026-11-06: backup import adds imported data and preserves existing sequences and history; duplicate handling and file validation remain to be specified. When returning to an unfinished activity, default to resuming its remaining time while allowing restart. Enable activity-end sound and notifications by default, subject to device/browser permissions, with controls to disable each. Automatically save a session plan draft locally before the session starts.

Owner decisions, 2026-11-06: version 1 supports English and Italian on web and Windows. Backup import detects matching records and avoids duplicates where possible; matching rules and validation remain to be specified. Users may edit and reorder upcoming activities during a session without changing completed activities. Skipping records the activity as skipped; automatic mode immediately starts the next activity, while manual mode waits for Start next.

Owner decisions, 2026-11-06: choose English or Italian based on device language and offer a manual override. Dashboard focus time counts actual time spent on focus activities, excluding breaks and paused time. Account deletion requires renewed identity verification and explicit deletion confirmation. If the system clock changes during a running session, warn of the discrepancy and offer recovery choices rather than silently changing the recorded session; detection thresholds and recovery details remain open.
