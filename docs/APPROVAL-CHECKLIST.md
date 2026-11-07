# Owner approval checklist — "Spec approved"

**Result, 7 November 2026:** the owner approved the designs, answered B1 to B5 (approved) and wrote the approval for the spec, in chat. See `docs/SPEC.md` section 7. The open gates in sections C and E remain.

Status when written: draft for the owner, 7 November 2026. This page is a checklist. It does not approve anything. Approval happens only when the owner writes "Spec approved" in chat after checking this page. Details: `docs/SPEC.md`, `docs/BUILD-READINESS.md`.

## What "Spec approved" means

- The agent may start build step 1. No product code exists before this.
- Autonomous mode starts (the owner intended it). It does **not** remove testing, independent review, dependency approval, or production authorization.
- Public production stays on hold (owner decision, 2026-11-07).

## A. Already decided (confirm only if you disagree)

| # | Decision | Where recorded |
| --- | --- | --- |
| A1 | Version 1: free, personal use, no public production, no public Windows release | `SPEC.md` section 7 |
| A2 | Stack: Vite + React + TypeScript, Tauri 2, Vercel `/api`, Firebase Spark | `SPEC.md` section 7 |
| A3 | Test devices: Windows 11 PC and iPhone | `SPEC.md` section 6 |
| A4 | Sign-in: email/password first. Google and Microsoft later. Apple postponed. | `SPEC.md` section 7 |
| A5 | After closure or an unreliable clock, the app asks the user how to recover | `SPEC.md` section 7 |
| A6 | AI: build and test with accounts that have no payment method. Cost notice. AI stays off until a test shows no paid fallback. | `SPEC.md` section 7 |
| A7 | After sign-out, cached account data needs sign-in. Export is offered before sign-out. | `SPEC.md` section 7 |
| A8 | When a free quota ends, online features pause with a clear message. The local timer keeps working. | `SPEC.md` section 5.1 |

## B. Needs your answer before approval

| # | Question | Recommendation |
| --- | --- | --- |
| B1 | **Dependencies.** Approve the candidate list in `BUILD-READINESS.md` section 3 (Vite, React, TypeScript, Tauri 2, firebase, idb, vite-plugin-pwa, Vitest, Playwright, i18next, ESLint, zod, bundled fonts)? | Approve the list. Step 2 starts with a compatibility test and pins exact versions. If a package must change to another major version, the agent reports it. A new package outside the list needs a new approval. |
| B2 | **Design.** Do you accept the mockups and the design system artifacts after review? | Review them when the design session finishes. Known open items: handoff shows 3:52 elapsed; real-device check on the iPhone is pending. |
| B3 | **First external write (step 1).** Allow one Vercel Hobby project linked to `Simooo1010/Sequential-timer`, with no environment variables, no custom domain, no billing, no team change? | Allow exactly this. Nothing else outside the repo is allowed until you approve it. |
| B4 | **Merging step PRs.** In Autonomous mode, may the agent merge a step PR into `main` after all gates pass (lint, build, tests, independent review)? `main` feeds the Vercel production deployment, which is for your personal use only. | Allow merge into `main` after the gates. Public production stays blocked. A written delegation goes into `SPEC.md` section 6. |
| B5 | **Independent review.** Is a separate agent session that did not write the code acceptable for the review gate? | Yes, with a strong model at High effort. You do the real-device checks. |

## C. Evidence that is still pending (not your decision)

- Design artifacts finished and checked at 320, 375, 768, 1200 and 1440 px, both themes, contrast numbers (design session running).
- Compatibility test of the new major versions (build step 2, first task).
- Free-tier facts that are not verified: own AI key from a server under Groq and OpenRouter terms; Groq free numbers; Firestore rules for self-deletion; sign-in inside the Windows WebView.
- Safari data eviction and notifications on the iPhone.
- Transitive licenses and `npm audit`.

## D. Your setup tasks (never paste secrets in chat)

| When | Task |
| --- | --- |
| Step 1 | Make sure your Vercel account is on the Hobby plan and can link the GitHub repo. |
| Before accounts (step 5) | Create a Firebase project on the Spark plan. Do not add billing. |
| Later | Google and Microsoft app registrations. Microsoft Store account. Not needed for version 1. |
| Each UI step | Test on your Windows 11 PC and your iPhone. Report: "I did X, saw Y, expected Z." |

## E. Held back on purpose

Public production, public Windows release (no free code-signing route known), Google and Microsoft sign-in, Apple sign-in, legal pages (needed only before any public release).

## F. How to answer

Reply in chat with your answers to B1 to B5, and write **"Spec approved"** only when you are ready. The agent then records the approval, the B answers and the date in `docs/SPEC.md` in a `SPEC:` commit before starting step 1.
