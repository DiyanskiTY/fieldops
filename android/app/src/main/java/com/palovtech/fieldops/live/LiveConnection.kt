package com.palovtech.fieldops.live

import kotlinx.coroutines.flow.Flow

/** What the API says over its live connection, as far as the app listens (api/src/modules/realtime/socket-hub.ts). */
sealed interface LiveEvent {
    /** Signed in on a new connection. Nothing from before is replayed: the app loads again. */
    data object Connected : LiveEvent

    /** A job of the technician's changed, was just given to them, or was taken from them: load it. */
    data class JobChanged(
        val jobId: Long,
    ) : LiveEvent

    /** The API turned the login token down. */
    data object Refused : LiveEvent

    /** What the technician's phone notification says (push-rules.ts): sent to the open app as well as by push. */
    data class Notification(
        val title: String,
        val body: String,
        val data: Map<String, String>,
    ) : LiveEvent
}

/**
 * The API's live updates for the signed-in technician: Socket.IO in the app ([SocketIoConnection]),
 * a fake in the tests of what sits on top. The same port as the dashboard's LiveConnection.
 */
fun interface LiveConnection {
    /** Connects with [token] when collected, connects again after a drop, and disconnects when collection stops. */
    fun events(token: String): Flow<LiveEvent>
}
