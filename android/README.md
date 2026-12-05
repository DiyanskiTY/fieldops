# FieldOps technician app

The Android app technicians work their jobs in: Kotlin, Jetpack Compose (Material 3), Hilt, Room, Retrofit with kotlinx.serialization, DataStore, CameraX, Coil and Firebase Cloud Messaging. Minimum Android 8 (API 26).

## Run it

1. Start the API on this PC (see the [root README](../README.md#quick-start-windows-powershell)).
2. Open the `android/` folder in Android Studio (Rabbit 2 or newer; it uses its own JDK) and run the `app` configuration on an emulator.
3. Sign in with a demo technician: the debug build has a button for each of the seed's technicians (password `demo1234`). Release builds have no demo buttons.

The app reaches the API at `http://10.0.2.2:3200/api/`, which is this PC as the emulator sees it. On a phone on the same Wi-Fi, put the PC's address in `android/local.properties` (not committed) and allow port 3200 through the Windows firewall:

```properties
fieldops.apiUrl=http://192.168.1.20:3200/api/
```

A Gradle property overrides both: `./gradlew assembleDebug -Pfieldops.apiUrl=...`. Plain HTTP is allowed in the debug build only; release builds talk HTTPS.

## Push notifications

Push needs a Firebase project (free). Without one the app builds and runs with push off, as CI does: while the app is open, a job given, changed, cancelled or taken back still shows at once with a notification (live updates), but a closed app hears nothing until it opens.

1. At https://console.firebase.google.com, add a project (Analytics can stay off).
2. Add an Android app with the package `com.palovtech.fieldops`, download `google-services.json` and put it at `android/app/google-services.json`. It is gitignored; the build turns push on when the file is there.
3. In the project settings, under Service accounts, generate a new private key and save it as `api/secrets/fieldops-firebase-adminsdk.json` (gitignored). In `.env`, set `FIREBASE_SERVICE_ACCOUNT_FILE=secrets/fieldops-firebase-adminsdk.json` and restart the API.
4. Use an emulator image with Google Play, sign in, and allow notifications when the app asks. Assigning a job to that technician on the dashboard now shows a notification that opens the job.

The app registers the phone with `PUT /api/me/devices/{token}` at sign-in and at every start, and removes it at sign-out. firebase-messaging 25.1 deprecated registration tokens in favour of registration by Firebase installation ID; the app and the API still use tokens, which work, and will move together.

## How it works

- **`JobRepository`** (`jobs/`) is the app's jobs: Room holds each job as the API last sent it, and the technician's unsent changes sit on top of it in an ordered outbox. Every change (start, arrive, a photo, the completion) is saved there first and sent from there with its `opId`, oldest first, so a job's photos reach the API before its completion. A job with changes still queued is never replaced by a load, and an older copy of a job never replaces a newer one. A change the API refuses becomes a notice on the job ([ADR 9](../docs/adr/0009-app-changes-go-through-one-outbox.md)).
- **`TechnicianFlow`** is the app's copy of the technician's part of the workflow, used only to show a change the API has not answered yet; otherwise the buttons come from the API's `allowedActions` ([ADR 10](../docs/adr/0010-app-checks-its-copies-against-the-api.md)).
- **`LiveJobs`** (`live/`) keeps the jobs current while the app is on screen: it listens to the API's Socket.IO events for the technician (through `SocketIoConnection`, a small client on OkHttp's WebSocket) and loads what they name. The API also sends it the notifications its push carries (a job given, changed, cancelled or taken back), which the app shows with or without Firebase; one notification per job, and a message that comes by push and live update alike rings once. Push covers the time the app is closed ([ADR 11](../docs/adr/0011-app-listens-to-live-updates-while-open.md)).
- **`FieldOpsApi`** is the API as the app uses it: Retrofit in the app, an in-memory fake with the API's rules in the tests.
- **`Session`** keeps the sign-in in DataStore. A 401 signs the technician out but keeps their unsent changes for when they sign in again; another technician signing in starts from nothing.
- The screens (`ui/`) render state from their ViewModels. Text fields hold Compose state, not flows, so fast typing never loses its place.

## Tests

```powershell
./gradlew testDebugUnitTest   # all JVM tests (Robolectric for Room, Compose and Android classes)
./gradlew ktlintCheck lintDebug testDebugUnitTest assembleDebug   # what CI runs
```

Each module was built test-first: its interface as a stub, its tests seen failing, then the implementation. The tests read the API's committed contracts: the DTOs are checked field by field against `api/openapi.json` (names, types, nullability, enums, limits), `TechnicianFlow` against `api/workflow.json` (and its on-site status against `api/src/modules/photos/photos.ts`), the push types against `api/src/modules/push/push-rules.ts`, and the live event names against `api/src/modules/realtime/socket-hub.ts`. So the app's tests fail when the API changes under it.
