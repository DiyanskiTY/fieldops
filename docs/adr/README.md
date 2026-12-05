# Architecture decision records

Decisions that shape FieldOps and should not be reopened without a good reason. One file per decision, numbered in order.

- [0001: One company per install](0001-one-company-per-install.md)
- [0002: The workflow lives in one pure module](0002-workflow-in-one-pure-module.md)
- [0003: Idempotent ops and stale checks on jobs](0003-idempotent-ops-and-stale-checks.md)
- [0004: Technician locations stay in memory](0004-last-location-in-memory.md)
- [0005: One zod schema per request](0005-one-zod-schema-per-request.md)
- [0006: Job files are served through signed links](0006-job-files-behind-signed-links.md)
- [0007: The report is made after the completion is committed](0007-report-after-the-completion-commits.md)
- [0008: The dashboard's day lives in one store that never goes backwards](0008-dashboard-day-in-one-store.md)
- [0009: The app's changes go through one outbox](0009-app-changes-go-through-one-outbox.md)
- [0010: The app checks its copies against the API's contracts](0010-app-checks-its-copies-against-the-api.md)
- [0011: The app listens to live updates while it is open](0011-app-listens-to-live-updates-while-open.md)
