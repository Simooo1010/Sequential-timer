# Sequential timer — product specification (draft)

**Status:** Discovery and design in progress. Not approved for implementation.

## 1. Goal

Help people maintain focus by planning a sequence of small, clearly named activities with specified durations. During a sequence, make the current activity and countdown prominent so the user knows what to do now and can move through the planned work with less interruption. The product is inspired by Focus Sprints, not a guarantee of increased productivity.

## 2. Agreed direction

- Support sequences of activities and optional breaks, with automatic or manual transition modes.
- Display the current activity and countdown prominently, with previous and next activities minimally visible. Distinguish work from breaks.
- Offer a website and an installable computer experience, usable offline and online.
- Store previous timers and related data, with accounts and synchronization between local and cloud data when online.
- Let users describe a sequence in natural language for AI-assisted creation. Explore free Grok or OpenRouter options; offline AI should be unavailable or use a local model according to user choice. Provider capabilities, pricing, privacy and feasibility require verification.
- Explore a database alternative to Supabase; no provider is selected.
- Light-mode visual direction: ivory background, bold red and orange details, bold sans-serif typography. A separate design chat is developing a design system and Figma mockups.

## 3. Data and integration scope

Undecided. Define exact entities, retention, account and sync behavior, external systems, permitted writes, and privacy requirements before implementation. No external data writes are currently specified or authorized by this document.

## 4. Open product decisions

Define supported operating systems and browsers; timer behavior during sleep, closure, background operation and connectivity changes; editing and recovery; work/break transitions and alerts; account and offline conflict handling; AI setup and review; accessibility; supported themes and screen sizes; privacy; data export and deletion; deployment; and success criteria. Review these with the owner rather than treating this list as final requirements.

## 5. Build order

To be agreed after discovery and design. Steps must be independently testable and reviewable.

## 6. Workflow settings

- Playbook: `https://github.com/Simooo1010/claude-project-playbook`, commit `9eec0996a77b87fc35adc4530a67149ac833be05`.
- Approval mode: Autonomous intended after explicit approval of the completed specification; otherwise specification/design phase.
- Owner: project owner; name not recorded.
- Test devices, supported themes/sizes, dependencies, commands, external write scope and hosting: undecided.
- Production merge/release: owner authorization required unless separately delegated in written settings.
- Design system: `DESIGN-SYSTEM.md` (in progress in a separate chat).

## 7. Decision log

| Date | Decision | By |
| --- | --- | --- |
| 2026-11-06 | Adopt the pinned external playbook for this project. | Owner |
| 2026-11-06 | Use Autonomous mode after all project details are defined and the spec is approved. | Owner |
| 2026-11-06 | Design both functionality and UI before implementation; build a separate design system and Figma mockups. | Owner |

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
