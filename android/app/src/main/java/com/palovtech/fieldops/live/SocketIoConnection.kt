package com.palovtech.fieldops.live

import com.palovtech.fieldops.core.api.ApiJson
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.flow
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds
import kotlin.time.toJavaDuration

/**
 * The API's Socket.IO server, spoken to over one WebSocket (Engine.IO 4, Socket.IO 5), receiving
 * only. The official Java client pins OkHttp 3 and a 2009 org.json; the app needs only this
 * much of the protocol, on the OkHttp it already has:
 *
 *   server → app   0{...}                  open: the app signs in with  40{"token":"..."}
 *   server → app   2                       ping: the app answers  3
 *   server → app   40{...} / 44{...}       signed in / token refused
 *   server → app   42["job.changed",{...}] an event: job.changed and job.removed (the app reads the
 *                                          job's id), notification (title, body and data, as a push)
 *   server → app   41, or 1                the server ended the connection
 *
 * A connection that drops or ends is opened again after [retryDelay].
 */
class SocketIoConnection(
    apiUrl: String,
    client: OkHttpClient,
    private val retryDelay: (attempt: Int) -> Duration = ::backoff,
) : LiveConnection {
    // No read timeout on an open WebSocket; OkHttp's own pings find a connection that died silently.
    private val client =
        client
            .newBuilder()
            .readTimeout(java.time.Duration.ZERO)
            .pingInterval(PING_INTERVAL.toJavaDuration())
            .build()

    /** Socket.IO is served at the API's origin (/socket.io/), not under /api/. */
    private val url =
        apiUrl
            .toHttpUrl()
            .newBuilder()
            .encodedPath("/socket.io/")
            .query(null)
            .addQueryParameter("EIO", "4")
            .addQueryParameter("transport", "websocket")
            .build()

    override fun events(token: String): Flow<LiveEvent> =
        flow {
            var attempt = 0
            while (true) {
                connection(token).collect { event ->
                    if (event == LiveEvent.Connected) attempt = 0
                    emit(event)
                }
                delay(retryDelay(attempt++))
            }
        }

    /** One connection's events, until it ends. */
    private fun connection(token: String): Flow<LiveEvent> =
        callbackFlow {
            val signIn = "40" + buildJsonObject { put("token", token) }
            val listener =
                object : WebSocketListener() {
                    override fun onMessage(
                        webSocket: WebSocket,
                        text: String,
                    ) {
                        when (text.firstOrNull()) {
                            OPEN -> webSocket.send(signIn)
                            PING -> webSocket.send(PONG)
                            CLOSE -> webSocket.close(NORMAL_CLOSURE, null)
                            MESSAGE -> onPacket(webSocket, text.substring(1))
                        }
                    }

                    private fun onPacket(
                        webSocket: WebSocket,
                        packet: String,
                    ) {
                        when (packet.firstOrNull()) {
                            CONNECT -> {
                                trySend(LiveEvent.Connected)
                            }

                            CONNECT_ERROR -> {
                                trySend(LiveEvent.Refused)
                                webSocket.close(NORMAL_CLOSURE, null)
                            }

                            DISCONNECT -> {
                                webSocket.close(NORMAL_CLOSURE, null)
                            }

                            EVENT -> {
                                readEvent(packet.substring(1))?.let { trySend(it) }
                            }
                        }
                    }

                    override fun onClosing(
                        webSocket: WebSocket,
                        code: Int,
                        reason: String,
                    ) {
                        webSocket.close(NORMAL_CLOSURE, null)
                        channel.close()
                    }

                    override fun onClosed(
                        webSocket: WebSocket,
                        code: Int,
                        reason: String,
                    ) {
                        channel.close()
                    }

                    override fun onFailure(
                        webSocket: WebSocket,
                        t: Throwable,
                        response: Response?,
                    ) {
                        channel.close()
                    }
                }
            val socket = client.newWebSocket(Request.Builder().url(url).build(), listener)
            awaitClose { socket.cancel() }
        }

    private companion object {
        // Engine.IO packet types.
        const val OPEN = '0'
        const val CLOSE = '1'
        const val PING = '2'
        const val PONG = "3"
        const val MESSAGE = '4'

        // Socket.IO packet types (inside an Engine.IO message).
        const val CONNECT = '0'
        const val DISCONNECT = '1'
        const val EVENT = '2'
        const val CONNECT_ERROR = '4'

        const val NORMAL_CLOSURE = 1000
        val PING_INTERVAL = 20.seconds
    }
}

/** The events the app listens to, as LIVE_EVENTS in api/src/modules/realtime/socket-hub.ts. */
internal object LiveEventNames {
    const val JOB_CHANGED = "job.changed"
    const val JOB_REMOVED = "job.removed"
    const val NOTIFICATION = "notification"
}

/** 1, 2, 4, 8, 16, then every 30 seconds. */
internal fun backoff(attempt: Int): Duration = minOf(30L, 1L shl minOf(attempt, 5)).seconds

/** ["job.changed", {"id": 7, ...}] as an event; null for events the app does not listen to, or cannot read. */
internal fun readEvent(json: String): LiveEvent? {
    val array =
        try {
            ApiJson.parseToJsonElement(json) as? JsonArray
        } catch (_: SerializationException) {
            null
        } ?: return null
    val name = (array.getOrNull(0) as? JsonPrimitive)?.text()
    val payload = array.getOrNull(1) as? JsonObject ?: return null
    return when (name) {
        LiveEventNames.JOB_CHANGED, LiveEventNames.JOB_REMOVED -> payload.id()?.let(LiveEvent::JobChanged)
        LiveEventNames.NOTIFICATION -> readNotification(payload)
        else -> null
    }
}

/** {title, body, data: {type, jobId}}: what a push carries (api/src/modules/push/push-rules.ts PushMessage). */
private fun readNotification(payload: JsonObject): LiveEvent.Notification? {
    val data = payload["data"] as? JsonObject ?: return null
    return LiveEvent.Notification(
        title = (payload["title"] as? JsonPrimitive)?.text() ?: return null,
        body = (payload["body"] as? JsonPrimitive)?.text() ?: return null,
        data = data.mapNotNull { (key, value) -> (value as? JsonPrimitive)?.text()?.let { key to it } }.toMap(),
    )
}

private fun JsonObject.id(): Long? = (get("id") as? JsonPrimitive)?.longOrNull

private fun JsonPrimitive.text(): String? = content.takeIf { isString }
