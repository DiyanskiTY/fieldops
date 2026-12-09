package com.palovtech.fieldops.jobs

import android.content.Context
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.hilt.work.HiltWorker
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.palovtech.fieldops.R
import com.palovtech.fieldops.core.auth.Session
import com.palovtech.fieldops.shift.ShiftTracker
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import java.util.concurrent.TimeUnit

/**
 * What waits for the API, sent in the background (ADR 9): the outbox's changes and a shift's start
 * or end. Asked for right after each change, run as soon as there is a network, and tried again
 * with a growing wait while the API cannot be reached, with the app closed too. WorkManager keeps
 * the request across restarts of the app and the phone.
 */
class OutboxWork(
    /** Asked for when needed: WorkManager starts on demand with the app's configuration (FieldOpsApp). */
    private val workManager: () -> WorkManager,
) : SendRequests {
    override fun request() {
        val sending =
            OneTimeWorkRequestBuilder<OutboxWorker>()
                .setConstraints(Constraints(requiredNetworkType = NetworkType.CONNECTED))
                // Linear, not exponential: a change queued later waits behind this sending, so its waits
                // must stay short (30 s, 60 s, 90 s...).
                .setBackoffCriteria(BackoffPolicy.LINEAR, FIRST_RETRY_SECONDS, TimeUnit.SECONDS)
                // At once when the phone allows it (the technician is waiting to see the change go).
                .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
                .build()
        // After a sending already asked for, never instead of it: a change queued while one runs
        // gets its own.
        workManager().enqueueUniqueWork(NAME, ExistingWorkPolicy.APPEND_OR_REPLACE, sending)
    }

    /** Forgets the sendings asked for (sign-out: nothing is left to send). */
    fun cancel() {
        workManager().cancelUniqueWork(NAME)
    }

    companion object {
        const val NAME = "outbox"
        private const val FIRST_RETRY_SECONDS = 30L
    }
}

@HiltWorker
class OutboxWorker
    @AssistedInject
    constructor(
        @Assisted context: Context,
        @Assisted params: WorkerParameters,
        private val session: Session,
        private val jobs: JobRepository,
        private val shift: ShiftTracker,
    ) : CoroutineWorker(context, params) {
        override suspend fun doWork(): Result {
            // WorkManager may start the app's process for this: the token must be read first.
            session.awaitLoaded()
            // At the same time: a shift's end does not wait for the photos queued before it.
            val results = coroutineScope { listOf(async { jobs.sendQueued() }, async { shift.sync() }).awaitAll() }
            // Signed out: what is left waits for the next sign-in, whose refresh sends it.
            return if (SendResult.RETRY_LATER in results) Result.retry() else Result.success()
        }

        /** Before Android 12 an expedited sending runs as a foreground service, with this notification. */
        override suspend fun getForegroundInfo(): ForegroundInfo {
            NotificationManagerCompat.from(applicationContext).createNotificationChannel(
                NotificationChannelCompat
                    .Builder(CHANNEL_ID, NotificationManagerCompat.IMPORTANCE_LOW)
                    .setName(applicationContext.getString(R.string.sync_channel))
                    .build(),
            )
            val notification =
                NotificationCompat
                    .Builder(applicationContext, CHANNEL_ID)
                    .setSmallIcon(R.drawable.ic_notification)
                    .setContentTitle(applicationContext.getString(R.string.sync_sending))
                    .setOngoing(true)
                    .build()
            // Only Android 8 to 11 get here, where a foreground service needs no type.
            return ForegroundInfo(NOTIFICATION_ID, notification)
        }

        private companion object {
            const val CHANNEL_ID = "sync"
            const val NOTIFICATION_ID = 2
        }
    }
