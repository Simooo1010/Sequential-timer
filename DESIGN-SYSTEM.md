# Sequential timer — design system and interface direction

**Status:** Draft for owner collaboration · 6 November 2026  
**Scope:** Desktop-first design exploration. This document is not an approved product specification.  
**Figma:** https://www.figma.com/design/dCXTpkeazgdIWOj0gYSwxm  
**Workflow:** Simooo1010/claude-project-playbook at `9eec0996a77b87fc35adc4530a67149ac833be05`.

## Product intent

Make it easy to plan a sequence of small named actions, give each a duration, and focus on one action at a time. A countdown and the current activity are the most prominent elements. Previous and next activities provide quiet context. Breaks are optional and clearly identified. The owner described automatic or manual transitions; their exact behavior remains to be specified.

## Design principles

1. **One thing at a time.** The current action and remaining time dominate the focus view.
2. **Warm, minimal, and playful.** Use generous space and an ivory canvas, with expressive red and orange accents and confident rounded shapes.
3. **Context without clutter.** Keep adjacent activities visible but visually secondary.
4. **Clear states.** Identify work and break with explicit labels as well as color; do not rely on color alone.
5. **User control.** Pause and transitions should be understandable, with behavior to be agreed in the product spec.

## Provisional visual foundations

These values are initial proposals for discussion, not approved tokens. Contrast and accessibility require formal verification before implementation.

| Role | Value | Intended use |
| --- | --- | --- |
| Canvas | `#FFFCF8` | Warm ivory background |
| Surface | `#FFFFFF` | Planning panel |
| Ink | `#28211E` | Primary text and controls |
| Secondary ink | `#776C63` | Supporting text; verify contrast |
| Focus red | `#EF2118` | Focus countdown and key accents |
| Break orange | `#FF5900` | Break countdown and accents; verify contrast |
| Break tint | `#FFF0E3` | Secondary break surface |
| Divider | `#DED6C9` | Subtle separators |

**Typography:** The owner selected Unbounded Bold for prominent activity titles and countdowns. Inter remains the supporting typeface in the exploration; its final selection remains open. Countdown digits should remain stable in width where available. Final scale, typeface, and font licensing/availability remain to be checked.

**Shape and spacing:** Spacious layouts, thin dividers, rounded activity cards, and pill-shaped primary controls. Initial desktop exploration uses a 1200 × 760 frame. Responsive rules, spacing scale, focus states, and minimum target sizes are pending.

## Proposed experience

- **Plan:** Add and order named focus steps with durations; add optional breaks. Choose automatic or manual transition. The draft planning screen illustrates a possible arrangement; editing, validation, and reordering are not yet designed.
- **Focus:** Show state label, current action, countdown, pause control, and minimal previous/next information. The draft does not define pause, skip, end, or recovery behavior.
- **Break:** Retain the same hierarchy while changing the label and accent. Do not imply that a break is always present.
- **Transition and finish:** Pending design. Clarify how manual advance works, what happens at zero, and what the user sees at completion.
- **Later capabilities:** Accounts, sync, offline use, saved sequences, and optional AI-assisted sequence creation are product intentions. Their scope, availability, privacy, and UX are not yet approved.

## Figma exploration

The Figma file contains editable desktop focus and break frames, the selected centered-list planning layout, AI planning and review, handoff and additional core journey drafts. Text and shapes are editable; this first exploration is not yet a reusable, token-bound component library or an interactive prototype. Sample activity names and durations are illustrative.

## Decisions and open questions

- Owner direction: desktop first; combine warm minimalism with bold, playful details. Light mode uses a near-white warm background, more saturated red and orange, large expressive bold sans-serif type, and a precisely centered focus composition.
- Decide whether this visual balance feels right after reviewing the frames, including the prominence of the red timer and the amount of supporting context.
- Define automatic and manual transitions, pause/resume, skip, completion, notification behavior, and interruptions.
- Define sequence editing, durations and limits, persistence, sync conflict behavior, offline experience, and optional AI flow in the product spec.
- Decide supported desktop sizes and later mobile layouts, plus required accessibility and device checks.
- Confirm supporting typography and accessible state colors; design keyboard focus, reduced motion, and non-color cues.

## Verification and hand-off

All three frames received visual screenshot checks. Responsive layouts, accessibility contrast, component reuse, interactive behavior, and real-device checks remain pending. No application code or production deployment is included. The complete product spec remains unapproved; Strict is the current default, with Autonomous intended after explicit spec approval. Independent code review and production quality gates remain applicable later.



## Decision update — 6 November 2026

The owner selected Unbounded Bold for the display typography and approved the vivid red direction. A similarly saturated orange is proposed for breaks. The owner selected the centered-list planning layout; the timeline and card alternatives were removed from Figma. The updated mockups are static design explorations; editing controls and transition behavior are not specified or interactive.


## Planning and AI direction — 6 November 2026

The owner chose planning option A, the centered list, as the direction. AI assistance should be integrated into the planning screen to help set up timers. Draft Figma frames `04A` and `04B` explore an inline prompt and a review state. Manual creation remains available. The proposed AI flow asks the user to describe their work, generates a draft for inspection, and requires a deliberate add action; when a plan already exists, the owner chose to offer both adding suggestions and replacing the plan. AI availability, privacy, provider, offline behavior, loading and failure states remain to be defined.

**Review mockup update:** `04B` now shows both “Replace plan” and “Add suggested steps”, and a grey “Add steps first” control. The review frame was visually inspected in the browser. This is a static exploration: confirmation, empty-plan handling, replacement behavior, and other states still require design.


## Owner decisions — dashboard, transitions, and history (6 November 2026)

- Open the app to a dashboard with a prominent New session action, saved sequences, and useful focus-session data. The owner selected focus time, completed sessions and activities, daily/weekly chart and recent sessions; precise metric definitions remain open.
- In manual transition mode, when an activity reaches zero show a transition screen with details of the finished activity and the upcoming activity, and a Start next button. The normal focus screen keeps previous and next activities minimally visible.
- During a session, provide pause, skip forward, go back, and end session early. Their precise timer and history effects remain to be defined.
- Keep a history of sessions. From history, the user can save a session as a reusable sequence for faster access. Automatic draft saving was suggested but was not explicitly decided.
- Ask the owner about missing behavior or data before designing a screen that depends on it.

## Owner decisions — dashboard and handoff details (6 November 2026)

- Dashboard should include focus time, completed-session count, completed-activity count, a daily/weekly chart, and recent sessions, alongside saved sequences and New session.
- Handoff should include the finished activity's name, planned duration, actual time and completed/skipped status, and full available details of the upcoming activity. The exact definition of actual time and the activity data model remain open.
- Automatic mode shows the handoff during the final ten seconds of the current activity, and then advances automatically. Behavior for activities of ten seconds or less, interruptions, and the exact handoff controls remain to be defined.
- Returning to a previous activity offers resume or restart; see the later decision for a finished activity.

## Additional owner decisions — 6 November 2026

Follow the system light/dark setting. Design and check both themes. Activities may include optional descriptions or notes. Automatic handoff replaces the focus view during the final ten seconds, keeps the countdown visible, and offers Pause. Returning to an activity offers resume remaining time and restart its full timer; the owner wants both even when it has finished. The owner subsequently specified that the timer waits at zero for an explicit choice.

When returning to a finished activity, the owner wants both a return at 00:00 and an option to add extra time, in addition to restarting the full timer. The timer waits for an explicit choice as specified below.

At 00:00 after revisiting a finished activity, wait for the user to choose Add time, Restart, or Continue to next; do not advance automatically.

## Screen coverage — work in progress

Existing Figma drafts include light focus and break, centered planning, AI prompt and suggestion review, handoffs, dashboard, history, paused and completion screens, finished-activity waiting, and a first dark focus exploration. The selected planning direction is the centered list. These are static explorations and not complete flows.

Still to design and review: dashboard with selected measures, saved sequences and new session; manual and automatic handoffs; running controls, paused and early-end states; session completion and history; saving a past session; sequence editing and notes; AI loading, error, offline, suggestion add/replace outcomes; account, sync and offline states; settings and system-following themes. Dark counterparts and accessibility checks remain needed. Do not treat these as approved behavior; clarify missing decisions with the owner.

## Mockup update — 6 November 2026

Removed the unselected timeline and card planning alternatives. Figma contains a redesigned automatic handoff and five new light-mode draft frames: dashboard, history, manual transition, paused session, and completion summary. The dashboard and handoff received a visual browser check; the other newly generated frames require review. Sample values are illustrative. In the automatic handoff, the example currently shows 4 minutes actual while eight seconds remain on a four-minute activity; correct that inconsistency before approving it. Dark counterparts beyond the earlier focus exploration are still missing. Figma AI daily credits and the Figma MCP Starter call allowance were exhausted; further design remains possible manually. Figma AI credits were used to generate the new drafts.

## Download requirement — owner direction

The web experience should offer a visible way to download a real Windows or Mac program. The installation, signing, distribution, update and offline details require owner decisions before those screens or implementation can be finalized. Do not equate a browser install prompt with a native program without agreement.

Owner update, 6 November 2026: version 1 targets Windows only; macOS is excluded because no Mac is available for testing. The web download experience should reflect that scope.

Owner update, 6 November 2026: the website should provide the same product experience as the Windows app, with a visible download option. Design and verify the complete Windows download and installation journey to a high standard. Platform-specific differences and installer details remain to be specified.

Owner decision (version 1 is Windows only; the Mac wording is historical): the installed Windows app should allow core timer use locally and offline without an account. Sign-in enables sync. Account prompts must not imply that sign-in is required for the local core timer.

## Desktop picture-in-picture

The owner requested a custom picture-in-picture experience built for the desktop application rather than the operating system's native picture-in-picture feature. Design and review its compact view before implementation.

Owner confirmation, 6 November 2026: the compact view should float above other apps and show the current activity, countdown, pause/resume, and a control to return to the full app. Its placement, visual treatment and any additional controls remain to be designed and reviewed.

## Proposed implementation and review contract — 6 November 2026

Use the desktop visual direction for responsive single-column mobile layouts; preserve usable controls at 320 CSS pixels and review 375, 768, 1200 and 1440 pixel widths. Follow system light/dark mode, support English and Italian, retain visible keyboard focus and reduced-motion support, and verify WCAG 2.2 AA contrast and interaction requirements. Use Inter for supporting text subject to license verification. See `docs/IMPLEMENTATION-PROPOSAL.md` for detailed state coverage and acceptance criteria. These are proposals, not evidence that missing mobile, dark, account, sync, AI-error, compact-window or installer screens have been designed or reviewed.

## Review board — 7 November 2026

The existing Figma layer list was checked in Chrome; it remains a desktop-led set with one dark focus frame. The Figma MCP Starter limit blocked structured access. A separate static [review board](docs/design-review.html) proposes mobile light/dark, recovery, conflict, AI error, deletion, compact and download screens. Browser security blocked opening the local file in this session; the board has not received a visual screenshot review. It is not an approved or complete design. The original handoff sample-time correction and accessibility, language and device checks remain pending.

## Fonts in the app (build step 3a, 8 November 2026)

- Families: Unbounded 700 (display) and Inter 400, 500, 600, 700 (text), latin and latin-ext subsets, woff2, in `src/assets/fonts/`. Loaded by `src/styles/fonts.css`; no font CDN.
- Source: the upstream Google Fonts OFL release as packaged by Fontsource, `@fontsource/unbounded` 5.3.0 and `@fontsource/inter` 5.3.0 (npm tarballs, `files/*.woff2`). Only the font files are committed; the npm packages are not a dependency and are not committed.
- License: SIL Open Font License 1.1. The license texts, with the copyright lines of both families, ship in `public/licenses/Unbounded-OFL.txt` and `public/licenses/Inter-OFL.txt` (served at `/licenses/`).
- Approved by the coordinator on 2026-11-08 (static files, no npm dependency).
