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
