# 2. The workflow lives in one pure module, and clients get allowedActions

Status: accepted, 2026-12-03

## Context

The status rules (who may move a job from which status to which) are needed by the API, the dashboard (which buttons to show) and the Android app (which buttons to show, also offline). Copying the rules into three code bases makes them drift.

## Decision

- `api/src/modules/workflow/workflow.ts` holds the rules as one transition table, with `decide()` and `allowedActions()`. It does no I/O.
- Every job the API returns carries `allowedActions` for the signed-in user. The dashboard shows only those.
- The table is exported to the committed `api/workflow.json`. A unit test fails when it falls behind the code, and the Android tests check the app's own (technician-only) rules against it.

## Consequences

- One place to change a rule, with an exhaustive test (every status × action × role).
- The Android app still holds a small copy of the technician's part, for offline use, guarded by its test against `workflow.json`.
