package com.palovtech.fieldops.push

import com.palovtech.fieldops.core.auth.Session
import com.palovtech.fieldops.core.auth.SessionState

/**
 * A push from the API (ADR 13: data only, so the phone never draws one by itself). The app shows
 * it as its own notification, one per job, as it shows the same news from a live update. Only for
 * the technician it was sent to: after sign-out, or meant for whoever used the phone before, it
 * shows nothing.
 */
class IncomingPush(
    private val session: Session,
    private val notifications: JobNotifications,
) {
    /** Shows the push; true when it was for the technician signed in (their jobs are worth loading). */
    suspend fun receive(data: Map<String, String>): Boolean {
        val state = session.awaitLoaded()
        if (state !is SessionState.SignedIn || data[PushRouting.USER_ID] != state.user.id.toString()) return false
        val title = data[PushRouting.TITLE]
        val body = data[PushRouting.BODY]
        if (title != null && body != null) notifications.show(title, body, data)
        return true
    }
}
