# Project memory

Updated: 2026-11-06. This is a concise project handoff; `docs/SPEC.md` is the draft product source of truth. Recheck current files, Git status and the pinned playbook at each session.

- Project: Sequential timer, a focus-oriented sequence of named, timed activities, inspired by Dr. Sahar Yousef's Focus Sprints.
- The owner wants a website and an installable computer experience usable offline, with account-based cloud synchronization when connected.
- Sequences should support automatic and manual transitions and optional breaks. AI may turn a natural-language description into a sequence; online provider and optional local offline model remain undecided.
- Visual direction: warm ivory light background, bold red and orange accents, bold sans-serif type, prominent centered activity and countdown, minimally visible previous/next activities, and clear distinction between work and breaks.
- A separate Codex chat is developing the design system and editable Figma mockups. Check its results before making overlapping design changes.
- Approval mode intended: Autonomous after the full detailed specification is explicitly approved. Production authorization remains separate unless delegated in writing.
- Playbook pinned at `9eec0996a77b87fc35adc4530a67149ac833be05`; reference repository is separate from this project.
- GitHub remote: `https://github.com/Simooo1010/Sequential-timer.git` (private at creation).
- No approved spec, implementation, verified deployment or completed QA as of this note. Product details, stack, database, providers, sync behavior and device support are still open.

- Design update: owner selected Unbounded Bold for prominent display text and liked the vivid red; a saturated orange is under review in Figma.
- Planning direction: centered list (option A). Owner wants AI integrated into the planning screen. Draft AI prompt and review screens are in Figma; the review frame shows a disabled-style start control, and AI behavior remains open.
- AI suggestions: owner chose both add to the existing plan and replace the plan. The Figma review frame now shows both options and a grey “Add steps first” control; the interaction remains a static design.
- Owner chose a dashboard as the entry point with New session, saved sequences and focus-session data. Manual transitions show finished and next activity details plus Start next. Pause, skip, back and end early are desired. Keep session history and let a past session be saved as a reusable sequence. Exact metrics and control effects remain open.
- Dashboard metrics selected: focus time, completed sessions, completed activities, daily/weekly chart and recent sessions. Handoff shows finished activity name, planned/actual time and completed/skipped status plus next activity details. Automatic mode shows the handoff in the last ten seconds before advancing. Previous-activity behavior must be flexible; options and defaults remain open.
- System-following light/dark mode is required. Activity descriptions or notes are optional. Automatic handoff replaces the focus view during the final ten seconds and provides Pause. Going back offers resume remaining time or restart, including for finished activities; at zero the timer waits for an explicit choice.
- Finished activity revisit: offer return at 00:00, add extra time, or restart the full timer. At 00:00 the timer waits for an explicit choice.
- Revisited finished activity at 00:00 waits for explicit Add time, Restart, or Continue to next.
- Owner requests a visible web download option for real Windows and Mac programs. Packaging, distribution, signing, updates and support remain undecided. A separate build chat is intended after design and complete spec approval, beginning with a Vercel project and repository connection.
- Installed desktop apps: core timer works locally and offline without an account; sign-in enables sync. Sync behavior still needs specification.
- Owner requests an application-built desktop picture-in-picture mode rather than native picture-in-picture. Exact presentation, controls and window behavior need confirmation.
