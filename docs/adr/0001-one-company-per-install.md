# 1. One company per install

Status: accepted, 2026-12-03

## Context

FieldOps is sold by PalovTech to small service companies, and PalovTech hosts each client's system. A multi-company (multi-tenant) design would need a `companies` table, a `company_id` on every row and a scope on every query, and it would bring a whole class of bugs where one company's data reaches another.

## Decision

One install serves one company. There is no `companies` table. Real-time updates go to a `dispatchers` room and to one room per technician, not to a room per company. The public demo is one made-up company.

## Consequences

- Each client gets their own database and deployment, which also keeps their data apart.
- Selling FieldOps as a shared SaaS later would need a migration that adds `company_id`. This is deliberately not prepared now.
