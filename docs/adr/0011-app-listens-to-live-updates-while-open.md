# 11. The app listens to live updates while it is open

Status: accepted, 2026-12-05

## Context

A job the dispatcher gives a technician, changes, cancels or takes back should show on their phone at once, with a notification. Push (FCM) does this, but only with a Firebase project, and it is built for an app that is closed: a push that arrives while the app is open only triggers a load. Until now the open app loaded its jobs only when the technician opened the list or pulled to refresh, so a change made meanwhile stayed hidden. The API already gives each technician a Socket.IO room of their own (`job.changed`, `job.removed`), and the dashboard keeps current the same way (ADR 8). What is news to a technician, and how it is worded, is decided in one place: `api/src/modules/push/push-rules.ts`.

## Decision

- While the app is on screen and a technician is signed in, `LiveJobs` keeps one Socket.IO connection open, signed in with the login token. It closes when the app goes to the background or the technician signs out. Push stays the way to reach a closed app.
- An event about a job is only a hint: the app loads what it names over HTTP, through `JobRepository` and its rules (ADR 9). `job.changed` and `job.removed` both load the job; loading a job the technician lost removes it from the phone. A new connection loads the day, because events are not replayed. A refused token triggers a load, whose 401 signs the technician out as usual.
- The API sends the open app the notifications its push carries: for every job change, the socket hub sends each technician a `notification` event with the title, body and data that `pushesFor` decides on, after the job's own event. The app shows it as push would. So push and the open app bring the same news in the same words: a job given ("New job"), changed ("Job changed", naming what changed: time, address, customer, details or priority), cancelled ("Job cancelled") or taken from them ("Job reassigned", "Job taken back"). Nobody hears about their own actions.
- An edit is news only when it changed something: `Jobs.update` reports the fields it gave another value (`JobChange.edited`), so an address sent again unchanged, or an edit that changed nothing, tells no one.
- One notification per job, showing its latest news, and each new message rings. With Firebase set up, a message reaches an open app twice (push and live update): the second, with the title and text of the one showing, is not posted again.
- The connection is `SocketIoConnection`, a small receiving-only Socket.IO client on OkHttp's WebSocket: it signs in, answers the server's pings, reads the events it listens to, and reconnects with a backoff (1 s up to 30 s). The official Java client was not used: it pins OkHttp 3 and a 2009 `org.json`, while the app is on OkHttp 5. Its tests play the server with MockWebServer, and a test checks the event names against `api/src/modules/realtime/socket-hub.ts` (ADR 10).

## Consequences

- An open app shows a job given, changed, cancelled or taken back within a second or two of the change, with its notification, with or without Firebase.
- A change made while the app is closed shows when the app opens; only push announces it then. Week 5's shift service, which keeps the app running during a shift, could keep the connection open as well.
- The `notification` event carries a push message's fields (title, body, data with `type` and `jobId`, as FCM delivers them). The API's realtime test pins them, the app's test reads the same shape, and the push types are checked against `push-rules.ts` (ADR 10). The jobs themselves are read through the HTTP API, which ApiContractTest checks.

## Considered

- The app working out the news itself, by comparing a job before and after the load (this ADR's first version did that for new jobs). It would be a second copy of `push-rules.ts` in Kotlin, and the app cannot tell a reassignment from a job taken back, nor which details an edit changed.
