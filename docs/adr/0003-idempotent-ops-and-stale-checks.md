# 3. Idempotent ops and stale checks on jobs

Status: accepted, 2026-12-03

## Context

The Android app queues changes while offline and sends them later, possibly twice (a response lost on a bad connection) and possibly after a dispatcher changed the same job. Two dispatchers can also drag the same job at the same moment.

## Decision

- A change may carry an `opId` (a UUID the client makes). It is stored on the `job_events` row with a unique index, so the history doubles as the idempotency log and no extra table is needed. A repeated op returns the job without applying the change again. An op used for a different change (another job, another user, another action or another technician) is a `409 CONFLICT`.
- The job row is locked before the op is looked up, so a retry that arrives while the first request is still running waits for it and then finds its event.
- A change may carry `expectedUpdatedAt`. The job row is locked (`SELECT ... FOR UPDATE`) and compared; a newer `updated_at` gives `409 STALE_JOB` and changes nothing.
- `updated_at` has millisecond precision and is set to `GREATEST(NOW(3), updated_at + 1 ms)`, so it grows with every change, even two in the same millisecond.
- A status change that the job's current status does not allow is `409 INVALID_TRANSITION`, whether or not `expectedUpdatedAt` was sent.

## Consequences

- Retries are safe. Conflicts are explicit, and the client reloads the job and decides what to do; the server never merges silently.
- The 409 body is the standard error shape. The client gets the current job with a GET, which keeps one error format across the API.
