# 9. The app's changes go through one outbox

Status: accepted, 2026-12-04

## Context

Technicians work in basements and on roofs: the connection comes and goes. A change made there (on the way, arrived, a photo, the completion with the signature) must not be lost, must show at once, and must reach the API in the order it was made: the API takes photos only while the job is in progress, so a job's photos have to arrive before its completion. An answer can be lost after the API applied the change, and the dispatcher can change the job meanwhile. Week 5 sends changes in the background (WorkManager); Week 4 already has to work with a bad connection.

## Decision

- Room is the app's copy of the technician's jobs, and the screens show only what Room holds. A job is stored as the API last sent it. The screens read a job together with its queued changes, notes and notices in one transaction (`StoredJob`), so a change written in one (a sent photo joins the job and leaves the queue) is never seen half done: reading them apart showed the photo twice, or not at all, for a moment.
- Every change goes into one outbox table, in the order it was made, with an `opId` made when it is queued (a photo's `clientId`). Its files (the photo, the signature PNG) are moved into the app's own folder with it. The screens lay the queued changes over the stored job, with the app's copy of the workflow (ADR 10), and mark the job "Waiting to send".
- The outbox is sent oldest first, one change at a time, by one sender behind a lock that a load also takes. Each change goes with the `updatedAt` of the job as the API last answered, so a chain of the technician's own changes never conflicts with itself, while a change the dispatcher made in between does (ADR 3).
- An answer becomes the job's copy and removes the change. No answer (offline), a 401, a 429 or a 5xx stops the sending; the change stays and goes next time with the same `opId`, which is safe because the API applies an op once. After a 429 or a 5xx a refresh still loads the jobs (the load leaves the waiting change's job alone), so one change the API keeps failing never freezes the list.
- Any other refusal (409 after a dispatcher's change, 403 or 404 for a job no longer theirs, 400 or 413) drops the change and the job's later changes, which followed from it, and their files. A notice on the job and the list says what was not applied and why, until the technician dismisses it. The job is loaded again as the API has it now (and removed when it is no longer theirs).
- A change the job's status does not allow (a second tap, or a photo after the job left "in progress") is not queued, and a photo handed over for it is deleted.
- A load never replaces a job that has changes queued, and never replaces a job with an older copy (a smaller `updatedAt`), the same rule as the dashboard's store (ADR 8).
- In Week 4 the outbox is sent right after each change, and on every refresh: when the list or a job opens, on pull to refresh, and when a push arrives. Week 5 adds a background worker that calls the same sender.

## Consequences

- Online and offline are one path: there is no separate offline mode to test. The repository's tests cover the order, the lost answer, the conflict, the job taken away and the queued job a load must not overwrite.
- A technician can lose work only when the dispatcher changed the job first, and then they are told exactly what was dropped. Photos queued after a refused step go with it; keeping them for a later upload is left for when it is needed.
- The enums the app reads (statuses, actions) must know every value the API sends: an APK older than the API would fail to read a new one. The contract test keeps them in step at build time; old APKs in the field become a concern only once the app is released (Week 5).
