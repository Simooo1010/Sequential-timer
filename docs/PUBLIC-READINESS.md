# Public readiness notes (2026-12-24)

Status: notes from the go/no-go check. Not approved product decisions.

## Dependency audit (after updating firebase 13.5.1 and vite 8.4.6)
- Browser bundle: checked that `dist/assets` contains no `grpc` or `websocket-driver` code. The earlier critical/high findings in those packages do not reach users.
- API functions: use only Web Crypto and `fetch`. No audited package.
- Left: 1 critical (`cross-spawn`) and 1 high (`tar`), both from `firebase-tools` (dev CLI). Build and test time only. Fix: upgrade `firebase-tools` in a separate PR.
- Moderate findings: eslint, vite-plugin-pwa and workbox (build time). The fix for vite-plugin-pwa is a major version, so it was not applied.

## Per-user limits in Firestore rules
Rules already enforce: only the owner with a verified email, allowed collections and fields, UUID document IDs, payload up to 900,000 characters, revision +1 on update (tests in `tests/rules`).
Rules cannot count documents in a collection. Cheapest alternatives: (1) budget alerts and quota on the Firebase project; (2) an app-side cap on sequences (the domain already has `LIMITS`); (3) later, a counter document updated in the same transaction. Not changed here. Publishing rules is a step for the owner.

## Error visibility (proposal, not enabled)
Option with no cost and no personal data: Vercel runtime logs for `/api` (already included) plus the function returning only error codes. For the browser, a tiny opt-in "report a problem" mailto link in Settings that pre-fills app version and error code, with no automatic sending. A third-party error tracker would need a CSP change and a privacy text update, so it is not proposed for now.
