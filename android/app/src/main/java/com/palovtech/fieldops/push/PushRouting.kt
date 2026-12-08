package com.palovtech.fieldops.push

import android.content.Intent

/** Where a tapped job notification takes the technician. */
sealed interface PushRoute {
    data class OpenJob(
        val jobId: Long,
    ) : PushRoute

    /** The Today list; [takenBack] says the job in the notification is no longer theirs. */
    data class OpenToday(
        val takenBack: Boolean,
    ) : PushRoute
}

/**
 * Reads a notification's data (api/src/modules/push/push-rules.ts: type and jobId, strings) into a
 * route. Every job notification is the app's own (push and live updates alike) and carries both.
 */
object PushRouting {
    const val TYPE = "type"
    const val JOB_ID = "jobId"

    /** The rest of a push's data (api/src/modules/push/push-sender.ts): whom it is for, and what it says. */
    const val USER_ID = "userId"
    const val TITLE = "title"
    const val BODY = "body"
    const val JOB_REMOVED = "job.removed"

    /** The push types the API sends, as PUSH_TYPES in push-rules.ts. */
    val TYPES = setOf("job.assigned", JOB_REMOVED, "job.cancelled", "job.changed")

    /**
     * The route of the intent that opened [MainActivity][com.palovtech.fieldops.MainActivity]. Opened
     * again from recent apps, the app gets the notification's old intent once more: that is no tap.
     */
    fun route(intent: Intent): PushRoute? {
        if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return null
        return route(intent.getStringExtra(TYPE), intent.getStringExtra(JOB_ID))
    }

    /** Null when the intent is not from a notification (an ordinary start of the app). */
    fun route(
        type: String?,
        jobId: String?,
    ): PushRoute? {
        if (type == null) return null
        val id = jobId?.toLongOrNull()?.takeIf { it > 0 }
        return when {
            type == JOB_REMOVED -> PushRoute.OpenToday(takenBack = true)
            type in TYPES && id != null -> PushRoute.OpenJob(id)
            else -> PushRoute.OpenToday(takenBack = false)
        }
    }
}
