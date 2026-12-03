# 7. The report is made after the completion is committed

Status: accepted, 2026-12-03

## Context

Completing a job stores the customer's signature, makes a PDF of the job with its photos, and emails it to the customer. The PDF takes time and the email depends on an outside SMTP server, which can be slow, down, or refuse the address. The technician is at the customer's door: the job must not fail to complete because an email did not go out. A phone on a bad connection may also send the same completion twice.

## Decision

- The completion (status `done`, the event, the signature and the `job_reports` row) is one transaction. The PDF and the email come after it commits.
- The completion request waits for the PDF and the email, so the app can tell the technician straight away whether the customer got the report. Every SMTP step has a 15-second timeout.
- A report remembers how far it got: `pdf_path`, then `emailed_at` or `email_error`. A failure is recorded, never thrown back at the technician. A dispatcher can resend the report.
- The work on one job's report runs one call at a time in the API process, so a retried completion or a double-clicked resend cannot make two PDFs or send the email twice by accident.
- When the API starts, it finishes the reports an interrupted run left behind (no PDF yet, or the email not tried).

## Consequences

- A job is done the moment the transaction commits, whatever happens to the email.
- One call at a time holds only within one API process, which is what one company needs (ADR 4). Several processes would need a lock in the database.
- An email the SMTP server accepted but never delivered is not seen; the customer can ask, and the dispatcher resends.
