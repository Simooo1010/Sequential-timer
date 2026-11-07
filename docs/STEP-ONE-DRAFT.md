# Step one — draft behavior and design review

Status: working proposal, 7 November 2026. This document turns the existing owner direction and readiness review into reviewable requirements. It is not an approved specification, a feasibility test, or a finished visual design. Where it differs from an older proposal, the more cautious rule below applies pending reconciliation and approval.

## Recovery and time

1. Save session state locally at each user action and transition. While reliable elapsed time is available, calculate the current activity from elapsed time, not the number of screen updates. Pausing stops elapsed session time.
2. When the app returns after sleep, reconcile using a platform-tested elapsed-time source. After closure or when that source is unavailable, show the estimated time away and explain that a device clock change may make it inaccurate. Offer **Apply estimated time** or **Resume from last saved state**. Neither choice deletes the recorded session. A clock discrepancy detected while the app is running also opens this choice; a closed app cannot promise to detect every clock change.
3. If the user applies elapsed time, automatic mode advances through activities in order and shows a summary when the whole plan has elapsed. Manual mode stops at the first completed activity and waits. A paused session stays paused. A finished activity revisited at zero waits for Add time, Restart, or Continue to next.
4. Acceptance: test sleep, closure, crash, pause, forward and backward clock changes, short activities and elapsed time beyond the entire plan on each supported platform. Results and limits must be recorded; no unattended notification is guaranteed.

## Account data and synchronization

- Guest and each signed-in account use separate local namespaces. Sign-in offers a copy of guest sequences and history into that account; declining leaves guest data unchanged. Active sessions stay on their originating device. Signing out stops account sync and returns to guest data; require sign-in before displaying a cached account namespace.
- Each synced record has a stable ID and revision. Preserve concurrent edits as separate versions; show the user both and offer **Keep this version** or **Keep both**. An edit against a deletion offers **Keep edited version** or **Confirm deletion**. Never discard an unresolved version silently.
- Deletions use tombstones. Define a backend-supported retention period before implementation. Devices beyond that period must complete a full reconciliation and cannot automatically restore deleted records. Offline changes and failed uploads remain queued and are retried without duplicating records. The local timer remains available when sync is unavailable.
- Acceptance: exercise first sign-in, decline, offline edits on two devices, simultaneous changes, edit versus delete, stale-device return, sign-out and interrupted retries with isolated test accounts. Retention and security rules remain unverified.

## Account deletion and AI safety

- Require recent reauthentication and an explicit confirmation. Stop further sync, mark deletion pending, remove cloud credentials and account data through retryable authorized operations, then remove the identity when cleanup can be reliably completed. Show pending or failed status until confirmed; document actual backup and log retention after provider verification. Preserve Windows-local data unless the user separately selects local deletion. Define the browser-local choice in the deletion screen as well.
- AI is optional, online, signed-in and initiated by the user. Before sending, display the provider, model and a privacy notice. Review suggestions before adding or replacing activities. Never include keys in exports, logs or client bundles. Store account-linked keys only with a reviewed server-side encryption and access-control design; its server-held key is not end-to-end encryption.
- The app must not add billing or require a paid subscription. A third-party API key may incur costs. Keep AI blocked until the provider's current terms, account controls and free path are verified against the owner's zero-cost requirement; do not promise that a free-labelled model prevents all charges. Manual planning remains available.
- Acceptance: verify authorization across two test accounts, secret isolation, rate limits, provider failure, key replacement and removal, interrupted deletion and accurate status. Independent security review is required before production.

## Reviewable screen outlines

These text wireframes define content and actions for visual design; they are not screenshots, validated layouts or Figma frames. The separate design work must be checked before editing the shared Figma file.

| State | Content and actions | Required variants |
| --- | --- | --- |
| Mobile focus | Current work/break label, activity, countdown; Pause, Back, Skip and End; adjacent activity context below. | 320 and 375 CSS px, light/dark, English/Italian; keyboard and touch. |
| Recovery | Last saved activity, estimated time away, uncertainty explanation; Apply estimated time, Resume from last saved state. | Running, paused, entire plan elapsed; narrow layout and dark theme. |
| Sync conflict | Record title, each version and its device/time where available; Keep this version / Keep both; edit-versus-delete choices. | Offline, retry, deletion conflict; mobile and dark. |
| Account deletion | Explain cloud and local effects, verified retention limitations, reauthentication, separate local-data choice, confirmation; pending/error progress. | Web and Windows; mobile and dark. |
| AI | Provider/model, privacy and cost notice, prompt, loading, preview with Add/Replace; clear unavailable and retry states. | Offline, quota/error, mobile and dark. |
| Compact Windows | Activity name, countdown, Pause/Resume and Return to full app; readable in a small always-on-top window. | Work, break, paused, handoff and zero; both themes. |
| Windows download | Windows-only download, system requirements and version; installation, update and failure guidance. | Download unavailable while trusted distribution is unverified; mobile and dark. |

Correct the existing automatic-handoff example: a four-minute activity with eight seconds remaining shows 3:52 elapsed, not 4:00. Verify contrast, visible focus, non-color status, reduced motion, long Italian text and touch targets. Produce and inspect actual representative mobile/dark designs and all missing flows before calling design complete.

## Remaining gates

- Reconcile this draft with `SPEC.md`, the implementation proposal and the design system after feasibility and design review. Resolve precise storage behavior, sync tombstone limits, deletion retention, test-device versions and provider-specific security controls.
- Verify free-tier eligibility, OAuth and desktop API origins, free AI and trusted Windows distribution separately. No dependency, account, external write or production release is approved by this document.
- Review actual mockups and obtain explicit approval of the complete specification and dependencies. Independent production review and real-device QA remain separate gates.
