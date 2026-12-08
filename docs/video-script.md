# The demo video (2–3 minutes)

The story the spec asks for: **create a job → push arrives on the phone → the marker moves on the map → photos and signature → the PDF in the inbox.** One take per shot, screen recording only, no voice needed: each shot has a caption to put on screen.

## Before recording

- The API, the dashboard and Mailpit running on this PC (README, Quick start), with `SIMULATED_TECHNICIANS=tech2@fieldops.local,tech3@fieldops.local,tech4@fieldops.local` in `.env` and `DEMO_MODE` off, so the phone's own position shows. Fresh demo data: `npm run db:reset` in `api/`, ten minutes before, so the simulated technicians have spread out.
- The technician app on the emulator (with Google Play, Firebase set up), signed in as tech1 (**Try the demo**), notifications and location allowed, on the My jobs list, off shift.
- The emulator's extended controls (⋯) → Location → Routes, with a route from the depot to the job's customer loaded, ready to play.
- The browser at http://localhost:4500 signed in as the dispatcher (**Try as dispatcher**), the window and the emulator side by side. Mailpit at http://localhost:8025 in a second tab.

## Shots

| #   | Time      | Screen                                                                                                                                       | Caption                                             |
| --- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| 1   | 0:00–0:12 | The map: three technicians driving around Stara Zagora, job pins by status.                                                                  | A dispatcher's live map of the field team           |
| 2   | 0:12–0:35 | **New job**: pick a customer, "AC not cooling", today 14:00–16:00, priority High. Save: the pin appears.                                     | Create a job; the address is placed on the map      |
| 3   | 0:35–0:50 | The board: drag the job onto Georgi Ivanov.                                                                                                  | Assign it by dragging it onto a technician          |
| 4   | 0:50–1:00 | The emulator: the "New job" notification drops down; tap it, the job opens.                                                                  | The technician's phone rings at once                |
| 5   | 1:00–1:20 | **Start**: the app offers the shift; Start shift; the maps app opens. Play the emulator route. Back on the dashboard: Georgi's marker moves. | On the way: the dispatcher sees them move           |
| 6   | 1:20–1:30 | **I've arrived**: the status changes on the board at the same moment.                                                                        | Every change reaches every screen, no refresh       |
| 7   | 1:30–1:50 | Airplane mode on. Two photos, a note. The job shows "Waiting to send". Airplane mode off: they go.                                           | Works without a signal; sends when it comes back    |
| 8   | 1:50–2:15 | **Complete job**: the customer's name, a signature with a finger, Complete. The board shows Done.                                            | The customer signs on the phone                     |
| 9   | 2:15–2:35 | Mailpit: the email with the PDF; open it: the job, the notes, the photos and the signature.                                                  | The customer gets a PDF report by email             |
| 10  | 2:35–2:45 | The job's page on the dashboard: the history, the photos, the report. End card: fieldops.palovtech.com, the APK on GitHub.                   | FieldOps: Angular, Node.js, Kotlin. Try it yourself |

## Notes

- Record at 1080p; crop the emulator to the phone. Speed up the drive in shot 5 (2×) if the route is long.
- Shot 7: the "Waiting to send" chip and its disappearance are the point; keep the toggle in view.
- The public demo cannot show shot 5 (it never shows a visitor's real position), so record against the local API as above.
