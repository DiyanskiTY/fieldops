# 8. The dashboard's day lives in one store that never goes backwards

Status: accepted, 2026-12-03

## Context

The board and the map show the same day. Its jobs and positions arrive three ways: a load over HTTP, the answers to the dispatcher's own changes, and live events. They can arrive in any order: a live event can overtake the load it belongs after, and the answer to a drag can arrive after the live event of the same change. Live events are not replayed, so whatever happened while the connection was down is simply missed. Two dispatchers can also drag the same job at the same moment.

## Decision

- One `DispatchStore`, provided by the dispatcher's layout, holds the day for every page.
- Every change goes through one pure `reduce(state, action)`. A job is replaced only by a copy with the same or a newer `updatedAt`, and a position only by a newer one, so the order things arrive in does not matter, and applying a change twice does no harm.
- The store loads the day again every time the live connection (re)connects, and when the dispatcher shows another day. A load's answer replaces the day, and everything that arrived while it was on its way (live events, answers to drags) is applied again on top of it: the answer may have been read before them. Without this, a job changed in the moment between the read and the answer would show its old state, and one that moved into or out of the day then would be missing or left behind.
- A drag is shown at once, sent with the job's `updatedAt` and a new `opId` (ADR 3), and undone if the API refuses it. A 409 also loads that job again, and the dispatcher is told someone else was first.
- The store also holds the jobs outstanding from earlier days (open, their window ended before today), whichever day is shown. They come with every load of the day, and the same reducer keeps them: a live event or a reschedule takes a job out once it is finished or moved, and puts one in that becomes outstanding. A failure to load them is reported on its own and does not keep the day from showing.
- The job detail page does not use the store: it loads its job again whenever a live event says the job changed.

## Consequences

- The board and the map always agree, and never show an older state after a newer one.
- One place to test: the reducer and the store's specs cover the orderings, the resync and the undo.
- A job that moves into the day while the connection is down appears at the next load, which the reconnection triggers.
