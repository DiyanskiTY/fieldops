# 6. Job files are served through signed links

Status: accepted, 2026-12-03

## Context

Photos, signatures and report PDFs show customers' homes, names and handwriting. The dashboard shows them in `<img>` tags and download links, which cannot send the `Authorization` header, and the Android app opens the PDF in another app. Public URLs would let anyone with a link see the files forever. A cookie session would add a second way to sign in just for files.

## Decision

- Files live on disk under `UPLOAD_DIR` as `<kind>/<jobId>/<uuid>.<ext>`. The API makes every name itself, so a stored path never comes from a request, and a path read back from a URL must match the same pattern before it touches the disk.
- Every job the API returns carries links of the form `/api/files/<kind>/<jobId>/<name>?exp=<unix seconds>&sig=<HMAC>`. The HMAC covers the file's path and `exp`, with a key derived from `JWT_SECRET` and a label of its own, so a link can never pass as a login token.
- A link works for `FILE_LINK_TTL_SECONDS` (default 1 hour), rounded up to the next 10 minutes so the same file keeps the same URL for a while and browsers can cache it.
- The files route is public and mounted before `requireAuth`: the signature is the permission. Request logs leave out `sig`.

## Consequences

- A leaked link stops working within the hour, and the files are never listed anywhere.
- Clients do not keep links: they get fresh ones each time they load the job.
- Moving the files to object storage later (S3 and similar) changes only the file store; its presigned URLs follow the same idea.
