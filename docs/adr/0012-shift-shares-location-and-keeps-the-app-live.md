# 12. A shift shares the phone's position and keeps the app live

Status: accepted, 2026-12-08

## Context

The dispatcher's map should show technicians moving while they work, and only then: the spec allows location only during a shift, after the technician agreed, with a notification showing the whole time, and only the last position kept (ADR 4). Android stops an app's background work soon after it leaves the screen, and lets a location foreground service start only while the app is on screen. ADR 11 left one gap: with the app closed, job news without Firebase showed only when the app was opened again.

## Decision

- **The shift is the phone's to keep.** `ShiftTracker` stores on/off in DataStore, so a shift survives a restart of the app, and tells the API (`POST /me/shift/start|stop`). Every start and end is also handed to the background worker that sends the outbox (`OutboxWorker`), and asked for again when the app starts with one untold, so End shift in a basement, or from the notification as the service stops, still reaches the dashboard. Trying at once only makes it quicker.
- **Positions are never queued.** Only the latest matters: one that cannot go is dropped, and at most one goes every 15 seconds. They are outside the job outbox (ADR 9): a position must neither wait behind a photo upload nor hold one up.
- **The API forgets shifts when it restarts** (ADR 4). A position it answers with 409 (not on shift) makes the phone start the shift again and send the position once more, so a deploy or the demo's nightly reset never stops a technician's marker for good.
- **One foreground service, `LocationService`**, with a low-importance "On shift" notification and an End shift action. The phone shares its position while `ShiftTracker.sharing`: on shift and signed in. The app starts the service while it is on screen, sharing and allowed location (`MainActivity`): after a start, after signing in again during a shift (a login token that expired mid-shift), and when the phone ended the app's process during one. It runs `ShiftTracker.track()`, which ends, and the service with it, when the sharing ends. It is not restarted by the phone in the background (`START_NOT_STICKY`): a location service may not start from there.
- **Starting a shift**: the Start shift switch on My jobs, or Start on a job while off shift, which offers the shift before the maps app opens (the offer lives in the job screen's state, so turning the phone keeps it). Location is asked for first, and on Android 13+ notifications too: Android hides a foreground service's notification from an app that may not show notifications, and the shift's must show the whole time. Approximate location is enough; refusing never blocks the job.
- **Live while on shift.** `LiveJobs` listens while the app is on screen **or** the technician is on shift: the service keeps the process alive, so job news arrives with its notification all through the shift, with or without Firebase.
- **Sign-out ends the shift** while the token still works, before the session ends (ADR 9's sign-out order); the wipe forgets it.
- The phone's position comes from Google Play services' fused provider (`FusedLocationSource`), every 30 seconds; `LocationSource` is the seam, with a fake in the tests.

## Consequences

- The dispatcher sees a technician from the moment their shift starts until it ends, with a position at most about 30 seconds old; the notification tells the technician the whole time.
- A shift ended offline stays "on" on the dashboard until the phone is back online (its position fades after 2 minutes and goes after 10).
- A phone without Google Play services shares no position; the shift still starts and ends.
- `ShiftTrackerTest` covers the shift and the positions against the fake API and a fake GPS; the service and the permission prompt are checked on the emulator.
