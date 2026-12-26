# Shared running session (design, step 1)

Status: design, 2026-12-26. Scope: one running session follows the person across devices signed in to the same account. Plans, drafts, preferences, device list and QR sign-in are later steps. Nothing here blocks them.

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
Real-time plans, drafts and preferences. Device list and sign-out of a device. QR sign-in. Push notifications for a closed iPhone app (web apps cannot ring on a locked iPhone).
