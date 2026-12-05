# FieldOps

Field service dispatch for small service companies, such as AC installers, repair teams and internet providers, that still dispatch jobs by phone. A dispatcher creates and assigns jobs on a live web dashboard. Technicians work them from an Android app, offline if they must, and finish with photos and the customer's signature. The customer gets a PDF report by email.

> **Status: in development (week 4 of 5).** The API is done: sign-in with roles, customers with geocoding, jobs and the validated status workflow (week 1), then shifts and positions, live updates, push notifications, photos, and completion with a signed PDF report emailed to the customer (week 2). The dispatcher dashboard is done too: a job board with drag-and-drop assignment, a live map, job details with the report, and customers (week 3). So is the technician's Android app: their jobs, the status steps, navigation, photos, the customer's signature and push notifications, with changes kept on the phone until they can be sent (week 4). Next come background sync, the shift with location sharing, a simulator and deployment (week 5).

## How a job moves

```mermaid
stateDiagram-v2
  [*] --> new: dispatcher creates
  new --> assigned: assign (dispatcher)
  assigned --> assigned: reassign (dispatcher)
  assigned --> new: unassign (dispatcher)
  assigned --> en_route: start (technician)
  en_route --> in_progress: arrive (technician)
  in_progress --> done: complete with signature (technician)
  new --> cancelled: cancel (dispatcher)
  assigned --> cancelled
  en_route --> cancelled
  in_progress --> cancelled
  done --> [*]
  cancelled --> [*]
```

The server validates every change and records it in the job's history. Each job it returns lists the `allowedActions` of the signed-in user, so the dashboard and the app show only the buttons that work. A technician only ever sees their own jobs. Jobs are never deleted: a job created by mistake is cancelled, so its history stays.

Changes are safe to retry and safe against conflicts:

- **`opId`**: a client-made UUID. The same change sent twice is applied once.
- **`expectedUpdatedAt`**: a change made from an outdated copy of the job gets `409 STALE_JOB` instead of overwriting someone else's work.

See [docs/adr](docs/adr) for why.

## In the field

- **Shifts and positions.** A technician starts a shift and the app shares their position. Only the last position is kept, in memory, and only during the shift; dispatchers see it on `GET /api/technicians` and live.
- **Live updates** (Socket.IO). A connection signs in with the login token. Dispatchers hear about every job change, position and shift; a technician hears only about their own jobs, and gets `job.removed` when a job is taken from them. The token is checked again every 5 minutes, so a deactivated account or an expired token is disconnected within 5 minutes.
- **Push notifications** (Firebase Cloud Messaging). A technician is told when they get a job, lose it, or a dispatcher changes or cancels it; nobody is told about their own actions. A change says what changed ("Time and address changed"), and an edit that changed nothing tells no one. Phones FCM no longer knows are forgotten. Push is off until `FIREBASE_SERVICE_ACCOUNT_FILE` is set, and the app needs the Firebase project's `google-services.json` (see [android/README.md](android/README.md)).
- **Photos.** Only the technician on a job in progress adds them. Each is stored once even if the upload is retried (the app's `clientId`), turned upright, shrunk to 1600 px and re-encoded without metadata, so no GPS position or camera details are kept.
- **Completing a job.** The technician sends the customer's signature with the completion. The API makes the PDF report (Bulgarian names print correctly) and emails it to the customer. If the email fails, the job is still done, the report says why, and a dispatcher can send it again. Reports an interrupted API left unfinished are finished when it starts.
- **Files.** Photos, signatures and PDFs are served through signed links that expire (`/api/files/...?exp&sig`), never public URLs, so `<img>` tags work without a login token.

## Technician app

The Android app (Kotlin, Jetpack Compose) is where technicians work their jobs. See [android/README.md](android/README.md).

- **My jobs.** Today's jobs, the open jobs left from earlier days, and the next 7 days, each with its time window, customer, address and status.
- **A job.** The step the technician can take now (Start, I've arrived, Complete job) comes from the API's `allowedActions`. Start also opens the phone's maps app at the job's address; the customer's number opens the dialer. While the job is in progress they write work notes and add photos (CameraX). The history and, once done, the report are there too.
- **Completing.** The customer signs on the screen; the signature goes to the API as a PNG with the notes and the signer's name, and the API emails the PDF report.
- **Offline.** Every change is saved on the phone first (Room) and sent from an ordered outbox, each with its `opId`: the screens show it at once, marked "Waiting to send", and it goes when the API can be reached again. A change the API refuses because the dispatcher changed the job first is dropped and explained on the job ([ADR 9](docs/adr/0009-app-changes-go-through-one-outbox.md)).
- **Live while open.** While the app is on screen it listens to the API's live updates (Socket.IO): a job the dispatcher gives, changes, cancels or takes back shows in the list at once, with the same notification push would bring ("New job", "Job changed", "Job cancelled", "Job reassigned") ([ADR 11](docs/adr/0011-app-listens-to-live-updates-while-open.md)).
- **Push.** While the app is closed, push (FCM) tells the technician. A notification opens the job it is about, or the list when the job was taken back.

## Stack

| Part                | Technologies                                                                                                   |
| ------------------- | -------------------------------------------------------------------------------------------------------------- |
| API                 | Node.js 24, Express 5, TypeScript, Knex, MariaDB 11.8, JWT (jose)                                              |
| Validation and docs | zod: one schema per request validates it, documents it in OpenAPI 3.1 (Swagger UI at `/api/docs`) and types it |
| Tests               | Vitest, supertest, against a real MariaDB; responses checked against the OpenAPI schemas                       |
| Geocoding           | OpenStreetMap Nominatim (no API key), limited to the company's service area                                    |
| Live and push       | Socket.IO, Firebase Cloud Messaging (firebase-admin)                                                           |
| Photos and reports  | sharp, PDFKit with DejaVu Sans, nodemailer (Mailpit in development)                                            |
| Dashboard           | Angular 21 with signals, PrimeNG 21, Tailwind CSS 4, Leaflet with OpenStreetMap, Angular CDK drag and drop     |
| Technician app      | Kotlin 2.4, Jetpack Compose (Material 3), Hilt, Room, Retrofit, DataStore, CameraX, Coil, Firebase Messaging   |

## Quick start (Windows PowerShell)

Requires Node.js 24 and Docker Desktop.

```powershell
Copy-Item .env.example .env
docker compose up -d --wait
cd api
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

The API runs at http://localhost:3200 and its documentation at http://localhost:3200/api/docs. The database is on host port 3308, and Mailpit (which catches outgoing email) is at http://localhost:8025.

Then the dashboard, in a second terminal:

```powershell
cd web
npm install
npm start
```

It runs at http://localhost:4500; in development, the sign-in page has buttons for the demo accounts. See [web/README.md](web/README.md).

And the technician app: open `android/` in Android Studio and run it on an emulator. It reaches the API on this PC at `http://10.0.2.2:3200`, and its debug build has buttons for the demo technicians. See [android/README.md](android/README.md) for a phone on Wi-Fi and for push.

Demo accounts, all with the password `demo1234`:

| Email                       | Role                          |
| --------------------------- | ----------------------------- |
| `dispatcher@fieldops.local` | Dispatcher                    |
| `tech1@fieldops.local`      | Technician (Georgi Ivanov)    |
| `tech2@fieldops.local`      | Technician (Nikolay Dimitrov) |
| `tech3@fieldops.local`      | Technician (Stefan Kolev)     |

The demo data is a made-up company in Stara Zagora: 12 customers and 14 jobs spread over yesterday, today and tomorrow, in every status. Street names are real and the coordinates are OpenStreetMap's for each address, so the map looks right; every business, person, phone number and email is invented.

`npm run db:reset` rebuilds the database and reloads the demo data; `npm run db:status` lists the migrations.

### Address lookup

A customer's address is looked up on OpenStreetMap (Nominatim, at most one request per second) unless the dashboard sends the point itself. The customer records which it was (`locatedBy`), so a point set on the map is kept until the dispatcher switches back to looking the address up. A job can have an address of its own (`siteAddress`), placed the same way; without one it is at the customer's address. Two things make lookups work for Bulgarian addresses:

- Street-type words (`ul.`, `ул.`, `улица`, `bul.`, `бул.`) are dropped before the search: Nominatim finds the house for "General Gurko 54" but nothing for "ul. General Gurko 54".
- `GEOCODER_VIEWBOX` limits the search to the company's area. Without it "..., Stara Zagora" can match a street of the same name in another town of Stara Zagora province.

`GEOCODER=off` turns lookups off; the dashboard then asks for the point on the map.

## Tests

```powershell
cd api
npm test                  # unit tests: workflow, push rules, images, PDF, file links, config, tokens, OpenAPI
npm run test:integration  # the HTTP API and Socket.IO against MariaDB (a separate fieldops_test database) and Mailpit
cd ../web
npm test                  # the dashboard: its store, board, job detail, forms, customer dialog, sign-in, map
cd ../android
./gradlew testDebugUnitTest  # the app: its job storage and outbox, the API contract, screens, signature, push routing
```

The modules were built test-first: each module's interface came first, then its tests (seen failing), then the implementation. The integration tests use only the HTTP API and Socket.IO, and every response they get must match `api/openapi.json`. The concurrency tests hold the job's row lock while two requests start, so they really overlap. Email and push go to recording fakes, except one test that sends a real email through Mailpit. No test can reach a host other than this machine, the test database and Mailpit.

## API

The full reference is the [OpenAPI document](api/openapi.json), also served at `/api/docs`.

| Endpoint                            | Who        | What                                                              |
| ----------------------------------- | ---------- | ----------------------------------------------------------------- |
| `POST /api/auth/login`              | anyone     | Sign in, get a bearer token (rate limited)                        |
| `GET /api/auth/me`                  | signed in  | The signed-in user                                                |
| `GET /api/technicians`              | dispatcher | Active technicians, with their shift and last position            |
| `/api/customers`                    | dispatcher | List, search, create (address geocoded), change, delete           |
| `GET /api/jobs`                     | signed in  | Jobs by window, filter by status, technician and time             |
| `POST /api/jobs`                    | dispatcher | Create a job                                                      |
| `GET /api/jobs/{id}`                | signed in  | One job with its history, photos and report                       |
| `PATCH /api/jobs/{id}`              | dispatcher | Change an open job's details                                      |
| `POST /api/jobs/{id}/actions`       | by action  | assign, unassign, cancel (dispatcher); start, arrive (technician) |
| `POST /api/jobs/{id}/photos`        | technician | Add a photo to the job in progress (multipart)                    |
| `POST /api/jobs/{id}/complete`      | technician | Complete with the customer's signature (multipart); makes the PDF |
| `POST /api/jobs/{id}/report/resend` | dispatcher | Email the report to the customer again                            |
| `POST /api/me/shift/start`, `/stop` | technician | Start or end my shift                                             |
| `PUT /api/me/location`              | technician | Share my position (during a shift)                                |
| `PUT`/`DELETE /api/me/devices/{t}`  | signed in  | Get or stop push notifications on this phone                      |
| `GET /api/files/{kind}/{job}/{f}`   | signed URL | A photo, signature or report PDF                                  |

Errors always have the same shape: `{"error": {"code", "message", "details"?}}`, with a closed list of codes.

Live events (Socket.IO at `/socket.io`, `io(url, { auth: { token } })`): `job.changed` (the job as the receiver sees it), `job.removed` `{id}`, `technician.position` and `technician.shift`. Events are not replayed: a client loads the current state over HTTP when it (re)connects.

## Repository layout

```
api/                 REST API (Express + TypeScript)
  src/modules/       auth, customers, devices, files, jobs, locations, photos, push,
                     realtime, reports, technicians, workflow
  openapi.json       the API contract (generated, committed; npm run contracts:export)
  workflow.json      the job workflow (generated, committed), for the Android app's tests
web/                 dispatcher dashboard (Angular)
android/             technician app (Kotlin, Jetpack Compose)
docs/adr/            architecture decisions
GLOSSARY.md          the words the code uses
```

## License

All rights reserved. FieldOps is a product of [PalovTech](https://palovtech.com).
