package com.palovtech.fieldops

import android.app.Application
import com.palovtech.fieldops.core.auth.Session
import com.palovtech.fieldops.core.auth.SessionState
import com.palovtech.fieldops.push.DeviceRegistration
import com.palovtech.fieldops.push.JobNotifications
import dagger.hilt.android.HiltAndroidApp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltAndroidApp
class FieldOpsApp : Application() {
    @Inject lateinit var session: Session

    @Inject lateinit var devices: DeviceRegistration

    @Inject lateinit var notifications: JobNotifications

    @Inject @ApplicationScope
    lateinit var scope: CoroutineScope

    override fun onCreate() {
        super.onCreate()
        notifications.createChannel()
        scope.launch {
            session.load()
            // Push registration is best effort at sign-in; every start tries again (the token may also have changed).
            if (session.state.value is SessionState.SignedIn) devices.register()
        }
    }
}
