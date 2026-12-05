package com.palovtech.fieldops.push

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.palovtech.fieldops.ApplicationScope
import com.palovtech.fieldops.core.auth.Session
import com.palovtech.fieldops.core.auth.SessionState
import com.palovtech.fieldops.jobs.JobRepository
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Push from the API (FCM). A message that arrives while the app is open is shown by the app
 * itself; either way the jobs are loaded again, so a job given, changed or taken back shows at once.
 */
@AndroidEntryPoint
class FieldOpsMessagingService : FirebaseMessagingService() {
    @Inject lateinit var session: Session

    @Inject lateinit var devices: DeviceRegistration

    @Inject lateinit var jobs: JobRepository

    @Inject lateinit var notifications: JobNotifications

    @Inject @ApplicationScope
    lateinit var scope: CoroutineScope

    // Deprecated with tokens since firebase-messaging 25.1 (see FcmPushTokens).
    @Suppress("OVERRIDE_DEPRECATION")
    override fun onNewToken(token: String) {
        scope.launch { if (signedIn()) devices.register(token) }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        scope.launch {
            if (!signedIn()) return@launch
            message.notification?.let { notifications.show(it.title.orEmpty(), it.body.orEmpty(), message.data) }
            jobs.refresh()
        }
    }

    /** The service can start the app's process: wait until the session has been read. */
    private suspend fun signedIn(): Boolean =
        session.state.first { it != SessionState.Loading } is SessionState.SignedIn
}
