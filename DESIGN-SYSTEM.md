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
| Break orange | `#FF6700` | Break countdown and accents; verify contrast |
| Break tint | `#FFF0E3` | Secondary break surface |
| Divider | `#DED6C9` | Subtle separators |

**Typography:** The baseline uses Inter. Three alternative display fonts are proposed in Figma: Bricolage Grotesque ExtraBold, Unbounded Bold, and Archivo Black. The owner has not selected a font. Use Extra Bold for the countdown and selected headings; Bold for activity names; Medium or Regular for supporting information. Countdown digits should remain stable in width where available. Final scale, typeface, and font licensing/availability remain to be checked.

**Shape and spacing:** Spacious layouts, thin dividers, rounded activity cards, and pill-shaped primary controls. Initial desktop exploration uses a 1200 × 760 frame. Responsive rules, spacing scale, focus states, and minimum target sizes are pending.

## Proposed experience

- **Plan:** Add and order named focus steps with durations; add optional breaks. Choose automatic or manual transition. The draft planning screen illustrates a possible arrangement; editing, validation, and reordering are not yet designed.
- **Focus:** Show state label, current action, countdown, pause control, and minimal previous/next information. The draft does not define pause, skip, end, or recovery behavior.
- **Break:** Retain the same hierarchy while changing the label and accent. Do not imply that a break is always present.
- **Transition and finish:** Pending design. Clarify how manual advance works, what happens at zero, and what the user sees at completion.
- **Later capabilities:** Accounts, sync, offline use, saved sequences, and optional AI-assisted sequence creation are product intentions. Their scope, availability, privacy, and UX are not yet approved.

## Figma exploration

The Figma file contains three editable desktop frames: **Focus — running**, **Break — running**, and **Plan a sequence**. Text and shapes are editable; this first exploration is not yet a reusable, token-bound component library or an interactive prototype. Sample activity names and durations are illustrative.

## Decisions and open questions

- Owner direction: desktop first; combine warm minimalism with bold, playful details. Light mode uses a near-white warm background, more saturated red and orange, large expressive bold sans-serif type, and a precisely centered focus composition.
- Decide whether this visual balance feels right after reviewing the frames, including the prominence of the red timer and the amount of supporting context.
- Define automatic and manual transitions, pause/resume, skip, completion, notification behavior, and interruptions.
- Define sequence editing, durations and limits, persistence, sync conflict behavior, offline experience, and optional AI flow in the product spec.
- Decide supported desktop sizes and later mobile layouts, plus required accessibility and device checks.
- Select a final typeface and accessible state colors; design keyboard focus, reduced motion, and non-color cues.

## Verification and hand-off

All three frames received visual screenshot checks. Responsive layouts, accessibility contrast, component reuse, interactive behavior, and real-device checks remain pending. No application code or production deployment is included. The complete product spec remains unapproved; Strict is the current default, with Autonomous intended after explicit spec approval. Independent code review and production quality gates remain applicable later.


