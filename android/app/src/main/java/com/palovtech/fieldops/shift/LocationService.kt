package com.palovtech.fieldops.shift

import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.palovtech.fieldops.ApplicationScope
import com.palovtech.fieldops.MainActivity
import com.palovtech.fieldops.R
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Shares the phone's position during the technician's shift (ADR 12): a foreground service whose
 * notification shows the whole time, with End shift. Started while the app is on screen
 * (MainActivity), it runs on with the app in the background and stops itself when the shift or the
 * session ends. While it runs, the app's process stays alive, and with it the live updates.
 */
@AndroidEntryPoint
class LocationService : Service() {
    @Inject lateinit var shift: ShiftTracker

    @Inject lateinit var source: LocationSource

    @Inject @ApplicationScope
    lateinit var appScope: CoroutineScope

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var tracking: Job? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(
        intent: Intent?,
        flags: Int,
        startId: Int,
    ): Int {
        if (intent?.action == ACTION_END_SHIFT) {
            // In the app's scope: tracking ends with the shift and the service with it, while the API
            // is still being told.
            appScope.launch { shift.stop() }
            return START_NOT_STICKY
        }
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notification(), FOREGROUND_TYPE)
        if (tracking?.isActive != true) {
            tracking =
                scope.launch {
                    shift.track(source)
                    stopSelf()
                }
        }
        // Not restarted by the phone in the background: the app starts it again when opened.
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    private fun notification() =
        NotificationCompat
            .Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(getString(R.string.shift_notification_title))
            .setContentText(getString(R.string.shift_notification_text))
            .setOngoing(true)
            .setContentIntent(
                PendingIntent.getActivity(
                    this,
                    0,
                    Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                    PendingIntent.FLAG_IMMUTABLE,
                ),
            ).addAction(
                0,
                getString(R.string.shift_end),
                PendingIntent.getService(
                    this,
                    1,
                    Intent(this, LocationService::class.java).setAction(ACTION_END_SHIFT),
                    PendingIntent.FLAG_IMMUTABLE,
                ),
            ).build()

    companion object {
        private const val CHANNEL_ID = "shift"
        private const val NOTIFICATION_ID = 3
        private const val ACTION_END_SHIFT = "com.palovtech.fieldops.END_SHIFT"
        private val FOREGROUND_TYPE =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0

        /** Starts it while the app is on screen (a location service cannot start from the background). */
        fun start(context: Context) {
            NotificationManagerCompat.from(context).createNotificationChannel(
                NotificationChannelCompat
                    .Builder(CHANNEL_ID, NotificationManagerCompat.IMPORTANCE_LOW)
                    .setName(context.getString(R.string.shift_channel))
                    .build(),
            )
            ContextCompat.startForegroundService(context, Intent(context, LocationService::class.java))
        }
    }
}
