package com.palovtech.fieldops.push

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.palovtech.fieldops.MainActivity
import com.palovtech.fieldops.R

/**
 * The "jobs" notification channel (the API sends channelId "jobs") and the notifications the app
 * shows itself while it is open: a push (FCM shows one only while the app is in the background),
 * and the same message over the live connection (LiveJobs). One notification per job, showing its
 * latest news.
 */
class JobNotifications(
    private val context: Context,
) {
    fun createChannel() {
        val channel =
            NotificationChannel(
                CHANNEL_ID,
                context.getString(R.string.push_channel),
                NotificationManager.IMPORTANCE_HIGH,
            ).apply {
                description = context.getString(R.string.push_channel_description)
            }
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }

    fun show(
        title: String,
        body: String,
        data: Map<String, String>,
    ) {
        if (!notificationsAllowed(context)) return
        val jobId = data[PushRouting.JOB_ID]
        // The same extras as a tray notification from FCM, so MainActivity routes both alike.
        val open =
            Intent(context, MainActivity::class.java)
                .putExtra(PushRouting.TYPE, data[PushRouting.TYPE])
                .putExtra(PushRouting.JOB_ID, jobId)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val id = jobId?.toIntOrNull() ?: 0
        val tray = NotificationManagerCompat.from(context)
        // While the app is open, push and the live connection both bring each message: it rings once.
        if (tray.activeNotifications.any { it.id == id && it.tag == null && it.notification.says(title, body) }) return
        val notification =
            NotificationCompat
                .Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_notification)
                .setContentTitle(title)
                .setContentText(body)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(
                    PendingIntent.getActivity(
                        context,
                        id,
                        open,
                        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
                    ),
                ).build()
        try {
            tray.notify(id, notification)
        } catch (_: SecurityException) {
            // The permission was taken back between the check and now: nothing to show.
        }
    }

    companion object {
        /** api/src/modules/push/push-sender.ts ANDROID_CHANNEL_ID. */
        const val CHANNEL_ID = "jobs"
    }
}

private fun Notification.says(
    title: String,
    body: String,
) = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() == title &&
    extras.getCharSequence(Notification.EXTRA_TEXT)?.toString() == body

/** Whether the app may show notifications (Android 13+ asks the technician first). */
fun notificationsAllowed(context: Context): Boolean =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
        PackageManager.PERMISSION_GRANTED
