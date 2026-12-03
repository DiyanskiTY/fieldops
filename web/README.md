# FieldOps dispatcher dashboard

Coming in week 3: the web dashboard dispatchers work in.

- Angular 21 with signals, PrimeNG 21 and Tailwind 4, dev server on port 4500.
- Sign-in with a role guard (technicians are sent to the app).
- Job board by status, with drag-and-drop assignment.
- Leaflet map with OpenStreetMap tiles, live technician markers and job pins.
- Job detail with history, photos, signature and the PDF report.
- Live updates through Socket.IO, no page refresh.

The API types are generated from [`../api/openapi.json`](../api/openapi.json), and the dashboard shows only the actions the API lists in `allowedActions`.
