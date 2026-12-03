# FieldOps technician app

Coming in weeks 4 and 5: the Android app technicians work their jobs in.

- Kotlin, Jetpack Compose, Coroutines/Flow, Hilt and Retrofit.
- Today's jobs, job detail with status buttons, and navigation to the address in the phone's maps app.
- Photos with CameraX and the customer's signature on a Compose Canvas.
- Push notifications (Firebase Cloud Messaging) that open the right job.
- Offline first: Room keeps the jobs and a WorkManager queue sends changes when the phone is online again, each with an `opId` so a retry never applies twice.
- Location is shared only during a shift, with a visible notification.

The app's own copy of the technician's workflow is checked in its tests against [`../api/workflow.json`](../api/workflow.json).
