# FieldOps

Field service dispatch for small service companies, such as AC installers, repair teams and internet providers, that still dispatch jobs by phone. A dispatcher creates and assigns jobs on a live web dashboard. Technicians work them from an Android app, offline if they must, and finish with photos and the customer's signature. The customer gets a PDF report by email.

> **Status: in development (week 1 of 5).** The API is done: sign-in with roles, customers with geocoding, jobs and the validated status workflow. Next come real-time updates, push notifications and reports (week 2), the dispatcher dashboard (week 3), the Android app (week 4), and offline sync and deployment (week 5).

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

## Stack

| Part                | Technologies                                                                                                   |
| ------------------- | -------------------------------------------------------------------------------------------------------------- |
| API                 | Node.js 24, Express 5, TypeScript, Knex, MariaDB 11.8, JWT (jose)                                              |
| Validation and docs | zod: one schema per request validates it, documents it in OpenAPI 3.1 (Swagger UI at `/api/docs`) and types it |
| Tests               | Vitest, supertest, against a real MariaDB; responses checked against the OpenAPI schemas                       |
| Geocoding           | OpenStreetMap Nominatim (no API key), limited to the company's service area                                    |
| Coming next         | Socket.IO, Firebase Cloud Messaging, PDFKit, Angular 21 with Leaflet, Kotlin with Jetpack Compose              |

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

A customer's address is looked up on OpenStreetMap (Nominatim, at most one request per second) unless the dashboard sends the point itself. Two things make lookups work for Bulgarian addresses:

- Street-type words (`ul.`, `ул.`, `улица`, `bul.`, `бул.`) are dropped before the search: Nominatim finds the house for "General Gurko 54" but nothing for "ul. General Gurko 54".
- `GEOCODER_VIEWBOX` limits the search to the company's area. Without it "..., Stara Zagora" can match a street of the same name in another town of Stara Zagora province.

`GEOCODER=off` turns lookups off; the dashboard then asks for the point on the map.

## Tests

```powershell
cd api
npm test                  # unit tests: workflow, config, tokens, geocoder, HTTP errors, OpenAPI document
npm run test:integration  # the HTTP API against MariaDB, in a separate fieldops_test database
```

The modules were built test-first: each module's interface came first, then its tests (seen failing), then the implementation. The integration tests use only the HTTP API, and every response they get must match `api/openapi.json`. The concurrency tests hold the job's row lock while two requests start, so they really overlap. No test can reach a host other than this machine and the test database.

## API

The full reference is the [OpenAPI document](api/openapi.json), also served at `/api/docs`.

| Endpoint                      | Who        | What                                                              |
| ----------------------------- | ---------- | ----------------------------------------------------------------- |
| `POST /api/auth/login`        | anyone     | Sign in, get a bearer token (rate limited)                        |
| `GET /api/auth/me`            | signed in  | The signed-in user                                                |
| `GET /api/technicians`        | dispatcher | Active technicians                                                |
| `/api/customers`              | dispatcher | List, search, create (address geocoded), change, delete           |
| `GET /api/jobs`               | signed in  | Jobs by window, filter by status, technician and time             |
| `POST /api/jobs`              | dispatcher | Create a job                                                      |
| `GET /api/jobs/{id}`          | signed in  | One job with its history                                          |
| `PATCH /api/jobs/{id}`        | dispatcher | Change an open job's details                                      |
| `POST /api/jobs/{id}/actions` | by action  | assign, unassign, cancel (dispatcher); start, arrive (technician) |

Errors always have the same shape: `{"error": {"code", "message", "details"?}}`, with a closed list of codes.

## Repository layout

```
api/                 REST API (Express + TypeScript)
  src/modules/       auth, customers, jobs, technicians, workflow
  openapi.json       the API contract (generated, committed; npm run contracts:export)
  workflow.json      the job workflow (generated, committed), for the Android app's tests
web/                 dispatcher dashboard (week 3)
android/             technician app (weeks 4 and 5)
docs/adr/            architecture decisions
GLOSSARY.md          the words the code uses
```

## License

All rights reserved. FieldOps is a product of [PalovTech](https://palovtech.com).
