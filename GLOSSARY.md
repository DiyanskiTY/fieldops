# Glossary

The words FieldOps uses in code, API and docs. One meaning each; when a word changes meaning, it changes here first.

## Domain

**Job**: one piece of work for one customer, at their address or at the job's own **site**, in a time window, for example "Boiler annual service, 09:00 to 11:00". It has a status, a priority and at most one technician.

**Site**: where a job's work is (`site` in the API): the customer's address, which the job follows when it changes, or an address for that job only (`siteAddress`), for a customer who wants the work done somewhere else. A site of its own is put on the map like a customer's address (see Located by). The map pin, the technician's navigation and the report all use the site.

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

**Located by**: how a customer's (or a job site's) coordinates were found (`locatedBy`): `address`, the address looked up on the map, or `map`, a point the dispatcher set on the map because the lookup could not find the address or found the wrong place. Sending the address without a point looks it up again in place of a point set before.

**Shift**: the time a technician is working, started and ended in the app (the Start shift switch on My jobs, or Start on a job while off shift). Their location is shared only during a shift, with a notification showing the whole time, and only the last position is kept, in memory (ADR 4, ADR 12). The phone keeps whether it is on; a start or end the API missed is told later by the background sender.

**Report**: the result of a done job: notes, photos, the customer's signature and the PDF sent to the customer. The PDF is made once and emailed once, after the job is done (ADR 7); the report records how far it got (`pdfUrl`, `emailedAt`, `emailError`), and a dispatcher can **resend** it.

**Photo**: a picture the technician takes on site while the job is in progress. The app gives each one a `clientId` when it is taken, so an upload retried after a lost answer is stored once.

**Signed link**: the URL of a job file (photo, signature, report PDF) that works without a login token until it expires, about an hour (ADR 6). The API returns fresh ones with every job.

**Upload folder** (`UPLOAD_DIR`): where the API keeps the job files (photos, signatures, report PDFs). Each database has its own: a `.database` file names its owner, and the API and the demo seed refuse a folder another database claimed.

**Device**: a phone that gets a user's push notifications, known by its FCM registration token. It belongs to whoever signed in on it last.

**Push notification**: a message on a technician's phone when they get a job, lose it, or a dispatcher changes or cancels it (`job.assigned`, `job.removed`, `job.changed`, `job.cancelled`). A change names what changed: time, address, customer, details or priority. Sent by FCM as data only, and to an app that is live as a live update too; the app shows it itself, one notification per job, and only to the technician it is for (ADR 13).

**Demo mode**: the public demo's deployment (`DEMO_MODE=true`): visitors try it as the demo dispatcher or technician without a password, limits per address keep anyone from filling it, no email goes to the made-up customers, positions sent by phones are not kept, and the data comes back every night (ADR 14). The dashboard and the app ask `GET /api/client-config` whether to offer it.

**Simulated technician**: a demo technician the API itself moves around Stara Zagora (`SIMULATED_TECHNICIANS`): on shift all day, doing rounds from their spot at the **depot** (the company's yard) to the open jobs given to them today, by window, a few minutes at each, then a break back at the depot. They never change a job's status (ADR 14).

**Live update**: an event sent over Socket.IO the moment something happens: a job changed or removed, a technician moved, a shift started or ended. Dispatchers get all of them; a technician only those about their own jobs, and the push notifications meant for them, which the app listens to while it is on screen (ADR 11).

**Position**: a technician's last reported location (latitude, longitude, accuracy), kept in memory during their shift and hidden once it is 10 minutes old (ADR 4).

**Board**: the dispatcher's view of one day's jobs grouped by status, with the technicians above them. A job is assigned by dropping it on a technician, and taken back by dropping it on the New column.

**Background sending**: the app's worker (WorkManager) that sends what waits for the API: the outbox's changes, and a shift's start or end. Asked for after each change and each start or end of a shift, run as soon as there is a network, and tried again later with the app closed too (ADR 9).

**Outstanding job**: a job still open (new, assigned, on the way or in progress) although its time window ended before today: missed, put off or not finished on its day. The board lists every one above the day it shows, whichever day that is, and the Board link counts them, so none is forgotten until it is done, cancelled or **rescheduled** (moved to a new time window, by default the same hours on the day shown).

**Day**: what the board and the map show: the jobs whose time window overlaps one day, from local midnight to the next.

**Stale position**: a technician's position that is more than 2 minutes old: the map shows it faded. After 10 minutes neither the API nor the map shows it.

**My jobs**: the app's list of a technician's jobs: their outstanding jobs, today's jobs (finished ones too), and the next 7 days **coming up**, a section per day. Days run from local midnight on the phone.

**Pending change**: a change the technician made in the app that the API does not have yet ("Waiting to send"). The app shows it at once and keeps it in the outbox until it is sent.

**Notice**: what the app shows when the API refused a pending change, usually because the dispatcher changed the job first: what was not applied, why, and which later changes to the job were dropped with it. It stays until the technician dismisses it.

**Work notes**: the technician's notes on the work done, for the report. The app keeps them as a draft on the phone while the job is in progress and sends them with the completion.

## Code design

These follow the vocabulary of the `codebase-design` approach.

**Module**: anything with an interface and an implementation, from a function to a folder.

**Interface**: everything a caller must know to use a module: types, rules, error modes. For the API's flows the interface is HTTP plus `api/openapi.json`, and the integration tests use exactly that.

**Seam / port**: a place where an implementation can be swapped. FieldOps has one only where two implementations really exist: `Geocoder` (Nominatim, or a fake in tests), `Mailer` (SMTP, off, or a recording fake), `PushSender` (FCM, off, or a recording fake) and `LiveUpdates` (the Socket.IO hub, or nothing). In the dashboard: `LiveConnection` (Socket.IO, or a fake in the specs). In the app: `FieldOpsApi` (Retrofit, or an in-memory fake with the API's rules), `PushTokens` (FCM, or off when the build has no Firebase project), `TokenHolder` (the session, or a fake), `LiveConnection` (Socket.IO, or a fake), `SendRequests` (WorkManager, or the test itself) and `LocationSource` (Google Play services' fused location, or a fake GPS).

**DispatchStore**: the dashboard's module that holds the day: its jobs, and the technicians with their shifts and positions. It merges loads, answers and live events so that nothing older replaces anything newer; what arrives while a load is on its way is applied again on top of the load (ADR 8).

**Shifts**: the API's module that starts and ends shifts and records positions, telling the open dashboards of each change and of nothing that did not change. Phones (over HTTP) and the simulated technicians go through it.

**Job change listener**: told about every job change once it is committed (push notifications, live updates). A listener that fails is logged and never undoes the change.

**Request schema**: the zod schema of one request body or query string (for example `JobCreate`). It validates the request, documents it in `openapi.json` and types it in the handler, so the three cannot drift (ADR 5).

**Outbox**: the app's queue of pending changes (Room table `outbox`), sent oldest first by one sender, each with its `opId` (ADR 9).

**JobRepository**: the app's module that holds the technician's jobs: what the API last sent, with the pending changes on top. Every change goes through it; a load never replaces a job with pending changes or with an older copy (ADR 9).

**ShiftTracker**: the app's module for the technician's shift: on or off (kept on the phone), the API told, and the positions sent while it is on, at most one every 15 seconds, never queued (ADR 12).

**TechnicianFlow**: the app's copy of the technician's part of the workflow, used only to show a pending change. Its tests check it against `api/workflow.json` (ADR 10).
