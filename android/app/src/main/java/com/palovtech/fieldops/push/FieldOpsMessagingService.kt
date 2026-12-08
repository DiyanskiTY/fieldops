package com.palovtech.fieldops.push

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.palovtech.fieldops.ApplicationScope
import com.palovtech.fieldops.core.auth.Session
import com.palovtech.fieldops.core.auth.SessionState
import com.palovtech.fieldops.jobs.JobRepository
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import javax.inject.Inject

/** Push from the API (FCM): every message goes to [IncomingPush], with the app open or not, then the jobs load. */
@AndroidEntryPoint
class FieldOpsMessagingService : FirebaseMessagingService() {
    @Inject lateinit var session: Session

    @Inject lateinit var devices: DeviceRegistration

    @Inject lateinit var push: IncomingPush

    @Inject lateinit var jobs: JobRepository

    @Inject @ApplicationScope
    lateinit var scope: CoroutineScope

    // Deprecated with tokens since firebase-messaging 25.1 (see FcmPushTokens).
    @Suppress("OVERRIDE_DEPRECATION")
    override fun onNewToken(token: String) {
        scope.launch { if (session.awaitLoaded() is SessionState.SignedIn) devices.register(token) }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        // FCM keeps the phone awake for this message only while this runs, on FCM's own worker
        // thread: the notification is shown before it returns (the one place the app blocks a
        // thread on purpose). Loading the jobs after it is a bonus; the list loads when opened anyway.
        val forTechnician = runBlocking { push.receive(message.data) }
        if (forTechnician) scope.launch { jobs.refresh() }
    }
}
