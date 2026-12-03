# Glossary

The words FieldOps uses in code, API and docs. One meaning each; when a word changes meaning, it changes here first.

## Domain

**Job**: one piece of work at one customer's address in a time window, for example "Boiler annual service, 09:00 to 11:00". It has a status, a priority and at most one technician.

**Status**: where a job is in the workflow: `new`, `assigned`, `en_route` (shown as "On the way"), `in_progress`, `done` or `cancelled`. `done` and `cancelled` are final.

**Action**: a request to change a job's status: `assign`, `unassign`, `start`, `arrive`, `complete`, `cancel`. Reassigning is an `assign` while the job is already assigned.

**Workflow**: the rules for which role may take which action from which status (`api/src/modules/workflow/workflow.ts`, exported to `api/workflow.json`). It is the only place these rules live.

**Allowed actions**: what the signed-in user can do with a job right now, as the API computes it from the workflow. Clients show buttons for these and never repeat the rules.

**Event**: one row of a job's history (`job_events`): its creation or one status change, who made it and when.

**Op** (operation id, `opId`): a UUID a client makes for one change. Sending the same op again returns the job as it is now instead of applying the change twice; using it for a different change is refused. The Android app relies on this when it syncs offline changes.

**Stale**: a client's copy of a job is stale when the job's `updatedAt` on the server is newer than the one the client sends as `expectedUpdatedAt`. The API answers `409 STALE_JOB` and the client reloads the job.

**Dispatcher**: a user who creates customers and jobs and assigns jobs to technicians, on the web dashboard.

**Technician**: a user who works the jobs assigned to them, in the Android app. A technician only ever sees their own jobs.

**Customer**: a person or business where the work happens: name, contact, address and its coordinates.

**Shift**: the time a technician is working. Their location is shared only during a shift, and only the last position is kept, in memory.

**Report**: the result of a done job: notes, photos, the customer's signature and the PDF sent to the customer.

**Board**: the dispatcher's view of jobs grouped by status, where jobs are assigned by drag and drop.

## Code design

These follow the vocabulary of the `codebase-design` approach.

**Module**: anything with an interface and an implementation, from a function to a folder.

**Interface**: everything a caller must know to use a module: types, rules, error modes. For the API's flows the interface is HTTP plus `api/openapi.json`, and the integration tests use exactly that.

**Seam / port**: a place where an implementation can be swapped. FieldOps has one only where two implementations really exist: `Geocoder` (Nominatim, or a fake in tests), and later `PushSender` and `Mailer`.

**Request schema**: the zod schema of one request body or query string (for example `JobCreate`). It validates the request, documents it in `openapi.json` and types it in the handler, so the three cannot drift (ADR 5).
