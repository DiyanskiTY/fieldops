package com.palovtech.fieldops

import android.content.Context
import androidx.core.app.NotificationManagerCompat
import coil3.SingletonImageLoader
import com.palovtech.fieldops.core.auth.LocalData
import com.palovtech.fieldops.jobs.JobRepository
import com.palovtech.fieldops.jobs.OutboxWork
import com.palovtech.fieldops.shift.ShiftTracker
import com.palovtech.fieldops.ui.camera.CAPTURES_DIR
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

/**
 * Everything of the technician's on the phone, cleared at sign-out or when another technician
 * signs in: the jobs with their changes, drafts and files, the shift and the sendings still asked
 * for, the photos the screens loaded (Coil's caches), photos taken but not handed to a job yet,
 * and the job notifications in the tray.
 */
class PhoneData(
    private val jobs: JobRepository,
    private val shift: ShiftTracker,
    private val outbox: OutboxWork,
    private val context: Context,
) : LocalData {
    override suspend fun clear() {
        outbox.cancel()
        jobs.clear()
        shift.clear()
        NotificationManagerCompat.from(context).cancelAll()
        withContext(Dispatchers.IO) {
            SingletonImageLoader.get(context).run {
                memoryCache?.clear()
                diskCache?.clear()
            }
            File(context.cacheDir, CAPTURES_DIR).deleteRecursively()
        }
    }
}
