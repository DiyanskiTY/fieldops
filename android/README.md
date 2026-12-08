# FieldOps technician app

The Android app technicians work their jobs in: Kotlin, Jetpack Compose (Material 3), Hilt, Room, WorkManager, Retrofit with kotlinx.serialization, DataStore, CameraX, Coil, Google Play services location and Firebase Cloud Messaging. Minimum Android 8 (API 26).

## Run it

1. Start the API on this PC (see the [root README](../README.md#quick-start-windows-powershell)).
2. Open the `android/` folder in Android Studio (Rabbit 2 or newer; it uses its own JDK) and run the `app` configuration on an emulator.
3. Tap **Try the demo**: the API signs in its demo technician (tech1) without a password. The button shows when the API offers it (`GET /api/client-config`): in development and on the public demo. Or sign in by hand with a seed technician (password `demo1234`).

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

## Release

A release is built for the public demo's API and signed with the release key; it never talks plain HTTP. Pushing a tag `v1.2.3` makes CI build it and attach `fieldops-v1.2.3.apk` to the GitHub release (version 1.2.3, version code 10203).

The release key, once, outside the repository (keep the file and its passwords safe: every later release must be signed with the same key):

```powershell
keytool -genkeypair -v -keystore fieldops-release.jks -alias fieldops -keyalg RSA -keysize 4096 -validity 10000
```

Then, in the GitHub repository's Settings → Secrets and variables → Actions:

| Secret                        | Value                                                                                        |
| ----------------------------- | -------------------------------------------------------------------------------------------- |
| `ANDROID_KEYSTORE_BASE64`     | the keystore file in base64: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("fieldops-release.jks"))` |
| `ANDROID_KEYSTORE_PASSWORD`   | the keystore's password                                                                      |
| `ANDROID_KEY_ALIAS`           | `fieldops`                                                                                   |
| `ANDROID_KEY_PASSWORD`        | the key's password                                                                           |
| `GOOGLE_SERVICES_JSON_BASE64` | `android/app/google-services.json` in base64 (push in the release)                           |

To build one on this PC, set `FIELDOPS_KEYSTORE_FILE`, `FIELDOPS_KEYSTORE_PASSWORD`, `FIELDOPS_KEY_ALIAS` and `FIELDOPS_KEY_PASSWORD` (environment or Gradle properties), then:

```powershell
./gradlew assembleRelease -Pfieldops.apiUrl=https://fieldops.palovtech.com/api/ -Pfieldops.version=1.0.0
```

Without the key, or with an `http://` API, the release build stops and says what is missing. R8 shrinks the release; the libraries bring their own rules.

## How it works

- **`JobRepository`** (`jobs/`) is the app's jobs: Room holds each job as the API last sent it, and the technician's unsent changes sit on top of it in an ordered outbox. Every change (start, arrive, a photo, the completion) is saved there first and sent from there with its `opId`, oldest first, so a job's photos reach the API before its completion. A job with changes still queued is never replaced by a load, and an older copy of a job never replaces a newer one. A change the API refuses becomes a notice on the job ([ADR 9](../docs/adr/0009-app-changes-go-through-one-outbox.md)).
- **Background sending** (`OutboxWorker`, WorkManager): a change is saved, the screen goes on at once, and the worker sends it as soon as there is a network, with the app closed too, trying again with a growing wait while the API cannot be reached.
- **`ShiftTracker`** (`shift/`) is the technician's shift: kept on the phone, told to the API (later, by the worker, when offline), and the positions sent while it is on, at most one every 15 seconds and never queued. **`LocationService`** runs it as a foreground service with an "On shift" notification and End shift; the app starts it while on screen ([ADR 12](../docs/adr/0012-shift-shares-location-and-keeps-the-app-live.md)).
- **`TechnicianFlow`** is the app's copy of the technician's part of the workflow, used only to show a change the API has not answered yet; otherwise the buttons come from the API's `allowedActions` ([ADR 10](../docs/adr/0010-app-checks-its-copies-against-the-api.md)).
- **`LiveJobs`** (`live/`) keeps the jobs current while the app is on screen or the technician is on shift: it listens to the API's Socket.IO events for the technician (through `SocketIoConnection`, a small client on OkHttp's WebSocket) and loads what they name. The API also sends it the notifications its push carries (a job given, changed, cancelled or taken back), which the app shows with or without Firebase; one notification per job, and a message that comes by push and live update alike rings once. Push covers the rest of the time; it is sent as data, and the app shows it itself, only to the technician it is for ([ADR 11](../docs/adr/0011-app-listens-to-live-updates-while-open.md), [ADR 13](../docs/adr/0013-push-is-sent-as-data-messages.md)).
- **`FieldOpsApi`** is the API as the app uses it: Retrofit in the app, an in-memory fake with the API's rules in the tests.
- **`Session`** keeps the sign-in in DataStore. A 401 signs the technician out but keeps their unsent changes for when they sign in again; another technician signing in starts from nothing. Sign-out ends the shift and turns push off while the token still works, then ends the session, then wipes the phone.
- An APK older than the API reads a status, priority or action it does not know as unknown: the job shows "Update the app to see this status" and offers nothing to do.
- The screens (`ui/`) render state from their ViewModels. Text fields hold Compose state, not flows, so fast typing never loses its place.

## Tests

```powershell
./gradlew testDebugUnitTest   # all JVM tests (Robolectric for Room, Compose and Android classes)
./gradlew ktlintCheck lintDebug testDebugUnitTest assembleDebug   # what CI runs
```

Each module was built test-first: its interface as a stub, its tests seen failing, then the implementation. The tests read the API's committed contracts: the DTOs are checked field by field against `api/openapi.json` (names, types, nullability, enums, limits), `TechnicianFlow` against `api/workflow.json` (and its on-site status against `api/src/modules/photos/photos.ts`), the push types and data against `api/src/modules/push/push-rules.ts` and `push-sender.ts`, and the live event names against `api/src/modules/realtime/socket-hub.ts`. So the app's tests fail when the API changes under it.
