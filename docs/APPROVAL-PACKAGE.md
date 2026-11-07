# Specification approval package — working draft

Status: not ready for approval, 7 November 2026. This index gathers proposals and evidence. It does not override the owner's recorded decisions in `SPEC.md`, establish dependency approval, or authorize implementation or release.

## What the product should do

The app offers a guest-accessible, offline-capable sequence timer for the web and Windows. Users create work and break activities, choose automatic or manual transitions, pause, skip, return, and review history. English and Italian and system-following light/dark themes are in scope. Local data can be exported. Accounts and opt-in synchronization add online capabilities; AI-assisted planning requires sign-in, an approved online provider and a user key. macOS and offline AI are outside version 1.

```mermaid
flowchart LR
  P[Plan on this device] --> T[Run the timer locally]
  T --> H[Save session history locally]
  H -->|User opts in| S[Sync saved data to account]
  P -->|Signed-in user requests| A[Review AI suggestions]
  A --> P
```

## Proposed implementation boundaries

- Share timer and UI logic across web and Windows. Bundle static assets in the desktop app; server endpoints run separately. No server secret enters client bundles.
- Keep active sessions on their originating device. Copy guest sequences and history only after the user opts in. Keep account data separated by account. Preserve conflicting edits for user resolution.
- On uncertain recovery after closure, show the estimated elapsed time and offer applying it or resuming the last saved state. This is an explicit proposal that qualifies the owner's requested automatic recovery, because an offline clock change may be undetectable. It must be reviewed rather than silently represented as an existing owner decision.
- Require reauthentication and confirmation for account deletion. Keep local Windows data unless separately selected. Never claim cloud cleanup complete while it is pending or failed. Verify actual backup retention.
- Do not attach billing or require paid services. Keep AI unavailable unless a free route, paid-fallback controls, privacy and key security are verified. Keep public Windows release blocked until a trustworthy no-cost distribution route is verified.

Detailed proposals, data bounds and test criteria: [implementation proposal](IMPLEMENTATION-PROPOSAL.md), [behavior and screen review](STEP-ONE-DRAFT.md), and [dependency review](DEPENDENCY-REVIEW.md). Where these drafts differ, resolve the conflict in `SPEC.md` before approval.

The 7 November consolidation in `SPEC.md` section 5.4 is the current proposed behavior for review. It is still a draft. Provider-specific retention, feasibility and the remaining visual review are not resolved by consolidation.

The [architecture and acceptance plan](ARCHITECTURE-AND-TEST-PLAN.md) describes proposed platform and security boundaries, concrete tests and owner-only setup. Its sign-out/offline cache tradeoff is a material proposal for owner review.

## Design evidence

The existing Figma file was inspected in Chrome on 7 November. Its visible layer list contains desktop planning, focus, break, AI, handoff, dashboard, history, pause and completion drafts, plus one dark focus draft. The Figma MCP Starter call limit blocked programmatic inspection. The existing handoff timing inconsistency remains to be corrected.

The separate [static design review board](design-review.html) proposes mobile light/dark focus, recovery, conflict, AI error, deletion, compact and download states. It is not a functional application or an accessible prototype. Chrome's local-file security policy blocked opening it during this session, so its visual layout has not been inspected. Review it in a permitted environment; verify responsive sizes, both languages, keyboard access and contrast. Missing flows and the original Figma handoff correction remain outstanding.

## Before the owner is asked to approve

- Reconcile the full specification and decision log, including clock uncertainty, account data access offline, cloud deletion and retry semantics, tombstone limits and export/import handling.
- Complete and visually inspect representative mobile and dark designs and remaining account, sync, offline, AI, Windows installation and recovery states. Correct the existing handoff example. Document any intentionally deferred states.
- Identify exact dependency versions and licenses, approved development resources and external writes. Verify or explicitly gate provider-specific feasibility and the free path. Confirm real-device availability and record owner-only setup.
- Provide the owner a final checklist of choices, dependencies, unresolved constraints and staged release gates. Explicit approval of that complete package is required before implementation. Autonomous mode starts only after that approval; production still requires separate authorization and independent review.

## Verification record

Public provider documentation was reviewed; no live cloud configuration, payment method, account creation, production write or provider test was performed. No application code, deployment, automated application tests, independent production review or real-device QA exists in this step. The initial review artifacts were merged in PR #3; later changes require their own verified checkpoint.
