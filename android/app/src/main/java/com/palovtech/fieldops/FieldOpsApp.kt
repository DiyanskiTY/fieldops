package com.palovtech.fieldops

import android.app.Application
import androidx.hilt.work.HiltWorkerFactory
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ProcessLifecycleOwner
import androidx.work.Configuration
import com.palovtech.fieldops.core.auth.Session
import com.palovtech.fieldops.core.auth.SessionState
import com.palovtech.fieldops.live.LiveJobs
import com.palovtech.fieldops.push.DeviceRegistration
import com.palovtech.fieldops.push.JobNotifications
import com.palovtech.fieldops.shift.ShiftTracker
import dagger.hilt.android.HiltAndroidApp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltAndroidApp
class FieldOpsApp :
    Application(),
    Configuration.Provider {
    @Inject lateinit var workerFactory: HiltWorkerFactory

    @Inject lateinit var session: Session

    @Inject lateinit var devices: DeviceRegistration

    @Inject lateinit var notifications: JobNotifications

    @Inject lateinit var liveJobs: LiveJobs

    @Inject lateinit var shift: ShiftTracker

    @Inject @ApplicationScope
    lateinit var scope: CoroutineScope

    /** WorkManager starts on demand with Hilt's workers (the manifest turns its own start-up off). */
    override val workManagerConfiguration: Configuration
        get() = Configuration.Builder().setWorkerFactory(workerFactory).build()

    override fun onCreate() {
        super.onCreate()
        notifications.createChannel()
        scope.launch {
            session.load()
            shift.load()
            // Push registration is best effort at sign-in; every start tries again (the token may also have changed).
            if (session.state.value is SessionState.SignedIn) devices.register()
        }
        // Live updates while the app is on screen, and all through a shift (the location service keeps
        // the process alive then); push covers the rest of the time.
        val onScreen =
            ProcessLifecycleOwner
                .get()
                .lifecycle.currentStateFlow
                .map { it.isAtLeast(Lifecycle.State.STARTED) }
        scope.launch { liveJobs.run(combine(onScreen, shift.onShift) { visible, working -> visible || working }) }
    }
}
