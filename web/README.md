# FieldOps dispatcher dashboard

The web dashboard dispatchers work in: Angular 21 with signals, PrimeNG 21, Tailwind CSS 4, Leaflet with OpenStreetMap, and Socket.IO for live updates.

## Pages

| Page                     | What it does                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/login`                 | Sign in. Development builds offer the demo dispatcher and technician.                                                                                                                                                                                                                                                                                                                       |
| `/board`                 | The day's jobs by status, with the technicians above. Drop a job on a technician to assign it, on the New column to take it back. Day by day. Above it, the jobs outstanding from earlier days (not finished on their day), with Reschedule; the Board link counts them.                                                                                                                    |
| `/map`                   | The day's jobs as pins coloured by status, and the technicians on shift as markers that move live. A position over 2 minutes old fades. Day by day, as on the board (both show the same day). A click on a pin shows its job in a card over the map, with a link to its page (whose back link then returns to the map).                                                                     |
| `/jobs/new`, `/:id/edit` | Create or change a job: customer, address, title, time window, priority, description. The address is filled in with the customer's; changing it gives the job an address of its own, looked up or set on the map. The chosen customer is shown beside the form (address, phone, email, map), so a namesake is not picked by mistake; the list searches names, addresses, phones and emails. |
| `/jobs/:id`              | One job: details, the actions the API allows, the history, and once done the photos, the signature, the PDF report and whether it was emailed.                                                                                                                                                                                                                                              |
| `/customers`             | Search, add, change and delete customers. A customer is put on the map by looking the address up or by setting the point on the map (when the address is not found, or is found in the wrong place); the dialog switches between the two.                                                                                                                                                   |
| `/use-the-app`           | Where a technician who signs in here lands: their work is in the Android app.                                                                                                                                                                                                                                                                                                               |

Everything updates live, with no refresh: a job a technician starts moves on the board, a reassignment shows at once on every open dashboard, and the map follows the technicians.

## How it is built

- **`DispatchStore`** (`src/app/core/dispatch/`) holds the day the board and the map show: its jobs, and the technicians with their shifts and positions. It loads the day over HTTP, keeps it current from the live connection, and loads it again whenever the connection comes back. Every change goes through one pure `reduce()`, which never lets an older copy of a job replace a newer one. Drag-and-drop changes are shown at once and undone if the API refuses them (ADR 8).
- **`LiveConnection`** is the seam to the live updates: Socket.IO in the app, a fake in the specs.
- **The API decides what is allowed.** Buttons and drop targets follow each job's `allowedActions`; the dashboard never repeats the workflow's rules.
- **The API's types are generated** from [`../api/openapi.json`](../api/openapi.json) into `src/app/core/api/schema.d.ts` (`npm run api:types`); CI fails when they fall behind.
- Standalone components with OnPush, lazy routes, and signals throughout. Times are shown in the dispatcher's own time zone.

## Run it

Start the API first (see the [main README](../README.md)), then:

```powershell
cd web
npm install
npm start
```

The dashboard runs at http://localhost:4500. The dev server forwards `/api` and `/socket.io` to the API on port 3200; set `FIELDOPS_API_URL` to use another one.

## Tests

```powershell
npm test        # Vitest: the store, the board, the job detail, the guards, the form, the map's markers
npm run lint
npm run build
```

The specs go through each module's interface: the store with a fake live connection and Angular's HTTP testing backend, the pages through their rendered HTML.
