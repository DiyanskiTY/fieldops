package com.palovtech.fieldops.live

import app.cash.turbine.test
import com.palovtech.fieldops.support.ApiSnapshots
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.test.runTest
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.QueueDispatcher
import okhttp3.OkHttpClient
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.time.Duration.Companion.milliseconds

/**
 * SocketIoConnection against a fake Socket.IO server (Engine.IO 4 over a WebSocket): what the app
 * sends, and which of the server's packets become events.
 */
class SocketIoConnectionTest {
    private val server = MockWebServer()

    /** What the app sent on the server's sockets, in order. */
    private val sent = LinkedBlockingQueue<String>()

    /** The server's side of each connection the app opened. */
    private val sockets = LinkedBlockingQueue<WebSocket>()

    @Before
    fun start() {
        // A reconnect after a test has its answers gets a 404 at once, instead of waiting for one.
        server.dispatcher = QueueDispatcher().apply { setFailFast(true) }
        server.start()
    }

    @After
    fun stop() = server.close()

    private fun acceptConnection() =
        server.enqueue(
            MockResponse
                .Builder()
                .webSocketUpgrade(
                    object : WebSocketListener() {
                        override fun onOpen(
                            webSocket: WebSocket,
                            response: Response,
                        ) {
                            sockets.put(webSocket)
                        }

                        override fun onMessage(
                            webSocket: WebSocket,
                            text: String,
                        ) {
                            sent.put(text)
                        }

                        // Like a real server: the app closing is answered, which ends the connection.
                        override fun onClosing(
                            webSocket: WebSocket,
                            code: Int,
                            reason: String,
                        ) {
                            webSocket.close(code, null)
                        }
                    },
                ).build(),
        )

    /** Its events, made on another thread: the test thread waits for the server's side by blocking. */
    private fun events(token: String) =
        SocketIoConnection(server.url("/api/").toString(), OkHttpClient(), retryDelay = { 10.milliseconds })
            .events(token)
            .flowOn(Dispatchers.IO)

    private fun nextSent(): String? = sent.poll(5, TimeUnit.SECONDS)

    /** Plays the server's part of a connection up to signing in, and returns the server's socket. */
    private fun signIn(token: String = "token-1"): WebSocket {
        val socket = checkNotNull(sockets.poll(5, TimeUnit.SECONDS)) { "the app did not connect" }
        socket.send("""0{"sid":"e1","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}""")
        assertEquals("""40{"token":"$token"}""", nextSent())
        socket.send("""40{"sid":"s1"}""")
        return socket
    }

    @Test
    fun `it signs in at the API's origin with the login token, then says it is connected`() =
        runTest {
            acceptConnection()
            events("token-1").test {
                signIn()
                assertEquals(LiveEvent.Connected, awaitItem())
                val url = server.takeRequest().url
                assertEquals("/socket.io/", url.encodedPath)
                assertEquals("4", url.queryParameter("EIO"))
                assertEquals("websocket", url.queryParameter("transport"))
                cancelAndIgnoreRemainingEvents()
            }
        }

    @Test
    fun `it answers the server's ping, so the server keeps the connection`() =
        runTest {
            acceptConnection()
            events("token-1").test {
                val socket = signIn()
                awaitItem()
                socket.send("2")
                assertEquals("3", nextSent())
                cancelAndIgnoreRemainingEvents()
            }
        }

    @Test
    fun `job events become events, and anything else is passed over`() =
        runTest {
            acceptConnection()
            events("token-1").test {
                val socket = signIn()
                awaitItem()
                socket.send("""42["technician.position",{"technicianId":3}]""")
                socket.send("""42["job.changed",{"id":7,"title":"Install split AC unit","status":"assigned"}]""")
                socket.send("""42["job.changed","not a job"]""")
                socket.send("42[not json")
                socket.send("""42["job.removed",{"id":8}]""")
                assertEquals(LiveEvent.JobChanged(7), awaitItem())
                assertEquals(
                    "job.removed loads the job too, which takes it off the phone",
                    LiveEvent.JobChanged(8),
                    awaitItem(),
                )
                cancelAndIgnoreRemainingEvents()
            }
        }

    @Test
    fun `the API's notification for the technician becomes an event, with the data a push carries`() =
        runTest {
            acceptConnection()
            events("token-1").test {
                val socket = signIn()
                awaitItem()
                socket.send("""42["notification",{"title":"Job cancelled: Boiler annual service"}]""")
                socket.send(
                    """42["notification",{"title":"Job cancelled: Boiler annual service",""" +
                        """"body":"Hotel Vereya Garden · 3 Dec, 09:00–11:00",""" +
                        """"data":{"type":"job.cancelled","jobId":"12"}}]""",
                )
                assertEquals(
                    LiveEvent.Notification(
                        title = "Job cancelled: Boiler annual service",
                        body = "Hotel Vereya Garden · 3 Dec, 09:00–11:00",
                        data = mapOf("type" to "job.cancelled", "jobId" to "12"),
                    ),
                    awaitItem(),
                )
                cancelAndIgnoreRemainingEvents()
            }
        }

    @Test
    fun `the app reads the job events by the names the API sends`() {
        val hub = ApiSnapshots.source("src/modules/realtime/socket-hub.ts")

        fun name(key: String) =
            checkNotNull(Regex("""$key: '([^']+)'""").find(hub)) { "no $key in socket-hub.ts" }.groupValues[1]
        assertEquals(name("jobChanged"), LiveEventNames.JOB_CHANGED)
        assertEquals(name("jobRemoved"), LiveEventNames.JOB_REMOVED)
        assertEquals(name("notification"), LiveEventNames.NOTIFICATION)
    }

    @Test
    fun `a token the API turns down is said`() =
        runTest {
            acceptConnection()
            events("old-token").test {
                val socket = checkNotNull(sockets.poll(5, TimeUnit.SECONDS))
                socket.send("""0{"sid":"e1","upgrades":[],"pingInterval":25000,"pingTimeout":20000}""")
                assertEquals("""40{"token":"old-token"}""", nextSent())
                socket.send("""44{"message":"Invalid token"}""")
                assertEquals(LiveEvent.Refused, awaitItem())
                cancelAndIgnoreRemainingEvents()
            }
        }

    @Test
    fun `a dropped connection is opened again and signs in again`() =
        runTest {
            acceptConnection()
            acceptConnection()
            events("token-1").test {
                signIn().close(1001, "server restarting")
                assertEquals(LiveEvent.Connected, awaitItem())
                signIn()
                assertEquals(LiveEvent.Connected, awaitItem())
                assertEquals(2, server.requestCount)
                cancelAndIgnoreRemainingEvents()
            }
        }
}
