# 4. Technician locations stay in memory

Status: accepted, 2026-12-03

## Context

The dispatcher's map shows where technicians are. Storing a location history would mean storing more personal data than the product needs, and the spec asks for only the last known position.

## Decision

The API keeps each technician's last position in memory, only while their shift is on, and drops it when the shift ends or after 10 minutes without an update. Nothing about location is written to the database. There is no Redis: one API process per install is enough for a small company.

## Consequences

- A restart of the API forgets positions; the app sends its next one within a minute.
- Running several API processes would need a shared store (Redis) for positions and for Socket.IO. That is not needed for one company.
