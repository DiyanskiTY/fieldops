# 5. One zod schema per request

Status: accepted, 2026-12-03

## Context

In week 1 every request body was described three times: express-validator chains checked it, hand-written JSON Schemas documented it in `openapi.json`, and hand-written TypeScript types were cast onto the checked data. Nothing kept the three in step, and they drifted twice in the first week. A field documented as nullable could not be cleared, and a date-time without seconds was accepted although the documentation required seconds. The tests checked responses against the documentation, but never requests.

## Decision

- Each request body and query string has one zod schema, next to its routes (for example `JobCreate` in `modules/jobs/jobs.router.ts`).
- `lib/request.ts` reads the body, query or path id through the schema (`parseBody`, `parseQuery`, `parseId`) and turns every problem into the API's `400 VALIDATION_ERROR` with `{"field","message"}` details.
- The OpenAPI document takes the request schemas from the same zod schemas (`openapi/zod.ts`, `z.toJSONSchema` of the input side).
- Handlers get their types from the schemas, with no casts.
- `lib/fields.ts` holds the shared field schemas (text, optional text, email, date-time, ids, comma-separated lists) with the messages clients see.
- Response bodies stay hand-written in `openapi/schemas.ts`: the integration tests already check every real response against them.

## Consequences

- A change to a request rule changes the validation, the documentation and the types together. The dashboard's generated types follow at the next `npm run contracts:export`.
- Rules that JSON Schema cannot express (lat and lng together, at least one field in a PATCH) are checked by zod refinements and stated in the schema's description.
- express-validator is no longer a dependency.
