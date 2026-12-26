# Shared running session (design, step 1)

Status: design, 2026-12-26. Scope: one running session follows the person across devices signed in to the same account. Plans, drafts and preferences are step 2 (below). Device list and QR sign-in are later steps. Nothing here blocks them.

## What the person sees
- Start on the PC. Open the phone. A banner says "Session running on your computer. Continue here". It does not jump to the session by itself.
- After "Continue here" both devices are active. Pause, resume, skip, back, add time, finish early, Start next, end: all work from both. The other device follows within a few seconds.
- Alerts (sound, notification) play only on the device used last. The session screen says which one. If that device is off or offline, the other open device takes over about 5 seconds after the step ends and plays the alert late. If no device is open, nothing plays. The time keeps running and the normal recovery on open applies.
- When the session ends, one record is saved to history. Both devices save the same record, so sync sees no duplicate and no conflict.

## Data
One document per account: `users/{uid}/live/current`. Fields:

| field | meaning |
|---|---|
| sessionId | the shared session |
| payload | the full Session as JSON (same schema as local) |
| seq | 1, 2, 3 ... one step per accepted write (compare and swap) |
| deviceId, deviceLabel | last writer, and `computer`, `phone` or `tablet` |
| domainAtSend | writer's session clock at send time (see Time) |
| ended | true when the session is completed or ended early |
| expiresAt | server time after which another session may take the slot |
| updatedAt | server time of the write |

Presence: `users/{uid}/devices/{deviceId}`: `label`, `app`, `lastSeen` (server time). Written once per app start (and after 30 minutes in the background). It gives each device a server-time sample for its own clock. It is also the base for the device list later.

Old apps (Windows 0.2.0, 0.2.1, and any cached web build) never read or write these paths. They keep working. New data is only added.

## Time
The session keeps timestamps in the clock of the device that started it ("session clock"). Each other device computes `skew = its offset to server time - session clock offset to server time` once, when it joins, and stores it with the session. Every `now` it passes to the engine is `Date.now() + skew`. Remaining time is computed locally from timestamps. No ticks are synced. The session record is never rewritten, so both devices keep byte-identical records.

Offset to server time: the presence write of each device (server `updatedAt` minus the midpoint of send and acknowledgement). The session clock offset is read from the document itself: `updatedAt - domainAtSend`. Error is about the network delay of one write.

## Rules of the game
- One writer at a time: `write` succeeds only if `seq` is still the one the device saw (transaction on the client, `seq + 1` check in the rules). A device that was asleep or offline has an old `seq`: its write is refused and it loads the newer state. An old command can never undo a newer one.
- Both sides changed at once: the first accepted write wins. The other device shows the winner's state and a short notice "Changed on your computer at the same time".
- Automatic steps: only the device used last stores and publishes the step end. Other devices show the derived state without saving it. If nothing was published 5 seconds after the end, any device may publish it. If two do, the first wins.
- Two different sessions: the slot is first come first served. The second device keeps its session on that device only and shows "Another session is running on your computer. This one stays on this device." Nothing is lost. The slot frees when the first session ends, or when it expires.
- Expiry: `expiresAt` = now + remaining time of the current step (all remaining steps in Automatic) + 12 hours. After that the rules allow a new session to take the slot, and devices do not offer the old one.
- Offline: the local session runs exactly as today. Changes are published when the network returns, if the cloud did not move on. If it did, the cloud state wins and a notice says so.
- Sync off or signed out: nothing is read or written. Switching sync off deletes nothing in the cloud by itself. Deleting the account deletes the live session and presence documents.

## Flow
```mermaid
sequenceDiagram
  participant PC
  participant Cloud as Firestore live/current
  participant Phone
  PC->>Cloud: start (seq 1)
  Cloud-->>Phone: snapshot (active, other device)
  Phone->>Phone: banner "Continue here"
  Phone->>Cloud: claim (seq 2, tx)
  Phone->>Phone: save same session, skew applied
  Phone->>Cloud: pause (seq 3)
  Cloud-->>PC: snapshot seq 3
  PC->>PC: save same session, shows paused
  PC->>Cloud: end (seq 4, ended)
  Cloud-->>Phone: snapshot seq 4
  Note over PC,Phone: both save the same final record, sync sees no conflict
```

## Cost on the free plan
Firestore free plan (checked 2026-12-26 on cloud.google.com/firestore/pricing): 50,000 reads, 20,000 writes, 20,000 deletes per day, per project.

Writes per user per day: one per command, one per step end, one per session start, about 10 presence writes. A heavy day (6 sessions, 8 steps, Automatic) is about 100 to 120 writes. A normal day is 20 to 40. Reads: each change reaches the other device once, plus one read per listener start. Own writes cost no read. Heavy day about 110 reads, normal day about 30.

So the free plan holds about 180 heavy or 600 normal users a day. If it gets close, the first lever is to publish only when the account has a second device seen in the last 14 days.

## Security
Rules: only the verified owner reads or writes. Fixed field list, `seq` exact, payload at most 300,000 characters, label from a list, `sessionId` is a UUID. A different session may replace the slot only when the old one ended or expired (server time). Rule tests on the emulator.

CSP: Firestore is already allowed (`firestore.googleapis.com`), for the site and for the Tauri app. No change needed. The listener uses the same host.

## Not in this step
Device list and sign-out of a device. QR sign-in. Push notifications for a closed iPhone app (web apps cannot ring on a locked iPhone).


# Step 2: plans, drafts and preferences follow you (design)

Status: design and build, 2026-12-26. Same account, same rules of privacy as step 1. Old apps (Windows 0.2.0, 0.2.1, cached web builds) never read or write the new paths and keep working.

## What the person sees
- A plan saved on one device shows on another open device within a few seconds, without a reload. The same for finished sessions in History.
- The plan being written (the draft) is there too. It goes to the cloud after a pause in typing, never per key. An untouched empty plan open on another device gives way to it.
- While you type in a plan, a change from another device never replaces it and never moves your cursor. It waits until you leave the field or pause for a few seconds.
- Language and the times shown in Focus follow the account.
- Offline changes line up when the network returns. If two devices changed the same plan at once, nothing is lost (see Conflicts).

## How it works
```mermaid
flowchart LR
  W[Local write: plan, draft, session] -->|signal, wait 3 s| S[Sync pass]
  L[Listener: other device wrote] -->|wait 0.3 s| S
  T[Timer 15 min, app comes back, network back] --> S
  S --> P[Plans and history: revisions, conflict list as before]
  S --> D[Draft: revisions, no list, copy on double change]
  PR[Preferences listener] --> M[Merge per field]
```
- A listener (only while the app is visible) watches `sequences`, `sessions` and `drafts` for documents written in the last 2 minutes by another device. It carries no data: it only starts the normal sync pass. So every protection of step 5d (revisions, conflict list, guards against local edits made during a pass) stays in force.
- A change made here sends a signal from the storage layer. A pass starts 3 seconds after the last change. Passes do not overlap; a request made during a pass is repeated after it.
- The screens that list plans and History reload when a pass brought data (a small counter, `syncedData.ts`).

## Drafts
Cloud: `users/{uid}/drafts/{id}`, same document shape and rules as plans. Rules for sending and receiving are in `src/sync/drafts.ts`.
- Only non-empty drafts of the last 30 days, and only the 5 most recent of this device, are uploaded. Empty drafts never leave the device.
- **Typing is never overwritten.** The planning screen tells sync which draft is on screen and when it was last changed. Sending is allowed while you type (it only reads the saved copy). Writing a cloud change into that draft is not: the pass skips it, the cursor is not moved past it, and the next pass (every 3 seconds while something waits) applies it after the pause. The screen then loads it.
- **Conflicts.** If this device and another changed the same draft, the device that syncs second keeps its text on the draft and uploads it. The version that was in the cloud becomes a copy (new id, lower in the "latest" order). The screen says "You and another device changed this plan at the same time" and offers "Open the other version". The first device receives the new version and the copy. Nothing is lost and nothing goes back and forth (unit test).
- Drafts are never deleted by sync. The `?sequence=` flow already creates a new draft per open; the 5 and 30 day limits keep the cloud small.

## Preferences: what is synced
| Preference | Synced | Why |
|---|---|---|
| Language | yes | belongs to the person |
| Focus times (elapsed, current time, activity end, session end, session left, progress) | yes | belongs to the person |
| Manual or Automatic | with the plan | it is a property of each plan, not a preference |
| Sound on/off, notifications | no | depends on the device and the browser permission |
| Background sounds (type, volume) | no | depends on speakers and place |
| AI key | no, as before | stays where it is today (sealed on the server for accounts, on the device otherwise) |
| Window and compact settings | no | depend on the screen |
| Theme | not a preference | follows the system |

Cloud: one document `users/{uid}/settings/prefs` with `payload` (JSON, at most 4000 characters), `deviceId`, `updatedAt`. Each synced setting is a field `{v, at}`. The newest `at` wins, per field.
- **First sync safe.** A device never sends a default. It sends a field only if the person chose it (it has an `at`). A value chosen before sync existed, with no cloud choice yet, is adopted once. If the cloud already has a choice and this device never made one, the cloud wins.
- **Clock safe.** `at` is the device clock but never lower than the newest `at` this device saw, plus one. A later choice wins even if a clock is minutes wrong.
- Writes use a transaction that merges field by field, so two devices writing together lose nothing.

## Saving writes of the running session
Step 1 wrote the running session on every command. Now a device publishes only if another device of the account was seen in the last 14 days (device records already exist). The computer listens to the (tiny) device collection. When a second device appears, even in the middle of a session, the computer publishes its current session at once, and the new device finds it. Before the device collection answers, the device publishes (safe). Tested with two browsers.

## Cost on the free plan
Free plan (Firestore Spark, checked 2026-12-26): 50,000 reads, 20,000 writes, 20,000 deletes per day.

Writes per user per day (new in step 2):
- plans and finished sessions: as before (about 10 on a heavy day)
- draft: one write per pause while typing, at most 15 on a heavy day, 5 on a normal one
- preferences: 0 to 2
- running session: 0 for a person with one device (new saving); about 100 to 120 on a heavy day with two devices

| Person | Writes per day | Users per day on the free plan |
|---|---|---|
| Normal, one device | 15 to 25 | about 800 |
| Normal, two devices | 40 to 60 | about 350 |
| Heavy, two devices | 130 to 150 | about 140 |

Reads per user per day: each pass reads at least one document per collection (3 queries), plus the preferences once; a changed document is read by the listener and by the pass (2 reads). The safety timer is now every 15 minutes instead of 5. A heavy two-device user is about 200 to 250 reads, a normal one 60 to 120. That is about 200 heavy or 500 normal users per day. Reads, not writes, are the limit for heavy users. If usage grows: lengthen the timer, attach the listeners only when a second device was seen (same rule as the running session), and watch the Firebase usage tab after the launch on 12 January.

## Security rules
`drafts` is added to the plan rules (same shape checks, revision plus one, UUID ids). `settings/prefs` is new: owner only, fixed field list, payload at most 4000 characters, server time. Emulator tests cover both.

## Privacy
The page (EN and IT) lists drafts, preferences and the "only with another device in the last 14 days" rule for the running session. Deleting the account deletes drafts, preferences, the running session and device records (test in `delete.spec.ts`).

## Not in this step
Device list and sign-out of one device, QR sign-in, push notifications.
