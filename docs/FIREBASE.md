# Firebase setup (build step 5)

Project: `sequential-timer-3e8b8` (Spark plan, no billing). Only this project is used (owner decision, 2026-11-08).

## Local emulator (all tests)

- `npm run test:rules` starts the Firestore emulator with `firebase emulators:exec` and runs the security rule tests in `tests/rules/` (Vitest, config `vitest.rules.config.ts`). It needs Java 11 or later. The first run downloads the emulator into `~/.cache/firebase/emulators`.
- The tests use emulator mock identities. They make no connection to the real project and need no credentials.
- CI runs the same command in the `firestore-rules` job (`.github/workflows/ci.yml`).

## Accounts in the app (step 5c)

- Build variables `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID` (see `.env.example`). They are the public web app config from the Firebase console, not secrets. Without them the app builds with accounts off. They are not set anywhere yet (no Vercel environment variable is approved).
- `npm run test:accounts` starts the Auth and Firestore emulators and runs `tests/accounts/` with Playwright against `vite --mode emulator` (`.env.emulator`). CI runs it in the `accounts` job.

## Data layout and rules (`firestore.rules`)

`users/{uid}/sequences/{id}` and `users/{uid}/sessions/{id}`. One document per synced record: `payload` (the record as JSON text, checked again by the app when read; empty for a deletion marker), `revision` (1 on create, +1 on each update), `deleted`, `deviceId`, `updatedAt` (server time). Only the signed-in owner with a verified email can read or write. Every other path is denied. The rules let the owner hard-delete their own records; the app does this only for account deletion (normal deletions are tombstone updates). An update can turn a tombstone back into a record (revision +1), as for any other update. Payload limit: 900,000 characters.

Sync (step 5d): `src/sync/plan.ts` (decisions, pure), `src/sync/engine.ts` (one pass, conflict resolution), `src/sync/remote.ts` (Firestore adapter), `src/sync/SyncContext.tsx` (when it runs). Unit tests with an in-memory cloud: `tests/unit/sync.test.ts`; adapter on the emulator: `tests/rules/firestore-remote.test.ts`; two browser profiles: `tests/accounts/sync.spec.ts`.

## Account deletion (step 5e)

Client-side: re-authentication, then `remote.deleteAll()` (all `users/{uid}/sequences|sessions` documents), then local cleanup (optionally keeping the data as guest data), then `deleteUser`. Test: `tests/accounts/delete.spec.ts` and the deletion unit tests in `tests/unit/sync.test.ts`. Limit: a second device still signed in may write again until its ID token expires (about one hour).

## Rules deploy (owner setup, not done yet)

The workflow `.github/workflows/firestore-rules-deploy.yml` (deploy job runs only on `main`) deploys `firestore.rules` and `firestore.indexes.json` after a merge to `main` that changes them, or when started by hand. It runs the emulator rule tests first. Until the secret below exists, it deploys nothing.

Owner steps (never paste the key into chat, files or commits):

1. In Google Cloud console for `sequential-timer-3e8b8`, create a service account (for example `rules-deployer`).
2. Give it only the roles **Firebase Rules Admin** and **Cloud Datastore Index Admin**. See the open question below about **Service Usage Consumer**.
3. Create a JSON key for it and paste the whole key into GitHub → repository Settings → Secrets and variables → Actions → New repository secret, name `FIREBASE_RULES_DEPLOY_KEY`. Delete the downloaded key file.
4. Start the workflow by hand (Actions → Firestore rules deploy → Run workflow) and check that it passes.

Open question (2026-11-13): `firebase deploy` for Firestore first checks that the Firestore API is enabled through the Service Usage API (`firebase-tools` 15.36.0, `lib/deploy/firestore/prepare.js` calls `ensure`, which reads `serviceusage.googleapis.com`). The two approved roles probably do not include `serviceusage.services.get` [UNVERIFIED, read from the tool source only]. Then the deploy fails until the account also has the read-only role **Service Usage Consumer**. This needs owner approval.
