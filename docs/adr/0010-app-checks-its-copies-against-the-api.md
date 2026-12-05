# 10. The app checks its copies against the API's contracts

Status: accepted, 2026-12-04

## Context

The app has to repeat some of what the API knows. It needs the technician's part of the workflow to show a change before the API has answered (ADR 9). Its Kotlin types mirror the API's JSON. Its form fields share the API's limits (the signer's name, the notes), and it reads the push types the API sends. ADR 2 says the workflow lives in one place, and copies drift.

## Decision

- The API's committed snapshots are the source: `api/openapi.json`, `api/workflow.json`, the push types in `api/src/modules/push/push-rules.ts`, the live event names in `api/src/modules/realtime/socket-hub.ts` and the one status `api/src/modules/photos/photos.ts` takes photos in (the app's `TechnicianFlow.worksOnSite`, which also decides when the job takes work notes). The app's tests read them from the repository (Gradle passes the folder and tracks the files as test inputs).
- `TechnicianFlow` is the only copy of the workflow in the app, and only the technician's transitions. `TechnicianFlowTest` checks every status and action against `workflow.json`. The app uses it only while a change is queued; otherwise the buttons come from the API's `allowedActions`.
- `ApiContractTest` compares each DTO with its schema field by field: names, types, nullability, required fields and enum values. What the app reads must cover every value the API may send; what it sends must fit what the API takes. The multipart part names, the field limits and the shape of the ids the app makes are checked too. A test proves the check finds a wrong type, an unknown field, wrong nullability and a missing enum value.
- The DTOs are written by hand, not generated: the app declares only the fields it uses, and JSON fields it does not know are ignored.

## Consequences

- A change to the API that breaks the app fails the app's tests in the same commit, as `schema.d.ts` does for the dashboard.
- The rules still live in one place: the copy cannot drift without a red test.
