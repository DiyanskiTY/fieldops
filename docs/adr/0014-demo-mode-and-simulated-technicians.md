# 14. Demo mode, and simulated technicians inside the API

Status: accepted, 2026-12-08

## Context

The public demo at fieldops.palovtech.com is one shared database: visitors must get in without an account, must not be able to fill it or email the made-up customers, and the map should look alive with nobody working. Visitors who install the APK all use one technician account, so a real phone's position would show its owner to everyone signed in as the dispatcher. The spec asks for a simulator that moves three technicians around Stara Zagora.

## Decision

- **`DEMO_MODE=true`** decides, in one place (`api/src/modules/demo/deployment-profile.ts`):
  - per-address limits on requests, changes, demo sign-ins, new jobs and customers, and uploads; a path counts however it is written (`/api/Jobs/` is `/api/jobs`, as Express routes it);
  - `POST /api/auth/demo {role}` signs in the configured demo dispatcher or technician without a password (`DEMO_LOGIN`, also on by default in development, so local dev has the same buttons);
  - the config refuses `SMTP_URL`: reports are made but never emailed;
  - **positions sent by phones are taken and not kept** (`keepNoPhonePositions`); shifts still start and end, and off shift a position is refused (409) as anywhere, so a phone still on shift after the nightly reset starts its shift again (ADR 12).
- **`GET /api/client-config`** tells the dashboard and the app whether to offer the demo; no demo password is in either client any more.
- **The simulated technicians run inside the API** (`modules/simulator`, started when `SIMULATED_TECHNICIANS` lists them; tech2–tech4 on the demo; tech1 is the visitors'). They change shifts and positions through the same `Shifts` module as phones, with no HTTP and no logins, so demo mode and the nightly reset need no special cases. They do **rounds** all day: each drives along the roads to the open jobs the dispatcher gave them today, by window, waits 4 to 8 minutes at each, goes back to their own parking spot at the depot for a break of 10 to 20 minutes, and starts the next round. So the map is alive whenever a visitor looks (the API restarts at the nightly reset, in the small hours), and a job given, moved or taken back shows at the next stop. **They never change a job's status**: a visitor working the board or the app is never overruled.
- **Roads come from a committed file**, `api/simulator-routes.json`: OSRM's routes over OpenStreetMap between the depot and every demo customer, made once by `npm run simulator:routes`. A place with no stored route (a customer a visitor added) gets a straight line.

## Consequences

- A visitor sees a live map within a minute of opening the demo, and can try both roles; nothing they do survives the night.
- A visitor's own position never shows on the demo, even when they start a shift in the APK. Showing a real phone moving is for a company's own install (or the video, recorded against a local API).
- The simulator is tested on a clock the tests move (`simulator-route.test.ts`, `simulator.test.ts`); its job query and the routes file in `simulator.int.test.ts`.
- New demo customers need `npm run simulator:routes` again (about two minutes at one request a second).
