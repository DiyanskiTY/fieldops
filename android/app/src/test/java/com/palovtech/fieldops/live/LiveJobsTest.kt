package com.palovtech.fieldops.live

import android.Manifest
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import androidx.test.core.app.ApplicationProvider
import com.palovtech.fieldops.push.JobNotifications
import com.palovtech.fieldops.push.PushRouting
import com.palovtech.fieldops.support.TestDataStores
import com.palovtech.fieldops.support.TestJobs
import com.palovtech.fieldops.support.sampleJob
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.onCompletion
import kotlinx.coroutines.flow.onSubscription
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import java.time.Instant

/** LiveJobs on a real JobRepository (in-memory Room, fake API) and a fake live connection. */
@RunWith(RobolectricTestRunner::class)
class LiveJobsTest {
    @get:Rule val temp = TemporaryFolder()

    @get:Rule val stores = TestDataStores()

    private val context: Application = ApplicationProvider.getApplicationContext()
    private val tray by lazy { shadowOf(context.getSystemService(NotificationManager::class.java)) }
    private val live = FakeLiveConnection()
    private val open = MutableStateFlow(true)
    private lateinit var jobs: TestJobs
    private lateinit var liveJobs: LiveJobs

    /** One connection at a time, like the real one: what the test sends reaches whoever listens. */
    private class FakeLiveConnection : LiveConnection {
        val events = MutableSharedFlow<LiveEvent>()

        /** The token of the open connection; null while none is open. */
        @Volatile var connectedWith: String? = null

        override fun events(token: String): Flow<LiveEvent> =
            events
                .onSubscription { connectedWith = token }
                .onCompletion { connectedWith = null }
    }

    @Before
    fun setUp() {
        jobs = TestJobs(temp.root, stores)
        runBlocking { jobs.signIn() }
        jobs.api.jobs[1] = sampleJob(1)
        shadowOf(context).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
        val notifications = JobNotifications(context).apply { createChannel() }
        liveJobs = LiveJobs(jobs.session, live, jobs.repo, notifications)
    }

    @After
    fun tearDown() = jobs.close()

    /** Waits (in real time: Room and the API answer on other threads) until [condition] holds. */
    private suspend fun eventually(
        what: String,
        condition: suspend () -> Boolean,
    ) = withContext(Dispatchers.Default) {
        withTimeout(5_000) {
            while (!condition()) delay(20)
        }
        assertTrue(what, condition())
    }

    /** Sends [event] once a connection listens. */
    private suspend fun send(event: LiveEvent) {
        eventually("a connection listens") { live.events.subscriptionCount.value > 0 }
        live.events.emit(event)
    }

    /** Events are handled one after another: once this one's effect shows, all before it are done. */
    private suspend fun settle() {
        jobs.api.dispatcherChanges(1) { it.copy(description = "settled ${Instant.now()}") }
        send(LiveEvent.JobChanged(1))
        val expected =
            jobs.api.jobs
                .getValue(1)
                .description
        eventually("the events before are handled") {
            jobs.repo
                .observeJob(1)
                .first()
                ?.description == expected
        }
    }

    private fun notifications(): List<Notification> = tray.allNotifications

    /** Listening, connected, and the day the connection loaded is on the phone. */
    private suspend fun TestScope.connected() {
        backgroundScope.launch { liveJobs.run(open) }
        send(LiveEvent.Connected)
        eventually("the day is loaded") { jobs.repo.observeJob(1).first() != null }
    }

    @Test
    fun `it listens only while the app is open and the technician is signed in`() =
        runTest {
            open.value = false
            backgroundScope.launch { liveJobs.run(open) }
            eventually("closed in the background") { live.connectedWith == null }

            open.value = true
            eventually("open on screen, with the login token") { live.connectedWith == jobs.session.token }

            open.value = false
            eventually("closed again in the background") { live.connectedWith == null }

            open.value = true
            eventually("open again") { live.connectedWith != null }
            jobs.session.signOut()
            eventually("closed at sign-out") { live.connectedWith == null }
        }

    @Test
    fun `a new connection loads the day, so nothing missed meanwhile is lost`() =
        runTest {
            backgroundScope.launch { liveJobs.run(open) }
            send(LiveEvent.Connected)
            eventually("job 1 is on the phone") {
                jobs.repo
                    .observeDay()
                    .first()
                    .today
                    .any { it.id == 1L }
            }
        }

    @Test
    fun `a job given to the technician shows at once`() =
        runTest {
            connected()
            jobs.api.jobs[9] = sampleJob(9, title = "Install split AC unit")

            send(LiveEvent.JobChanged(9))
            eventually("the job is listed") {
                jobs.repo
                    .observeDay()
                    .first()
                    .today
                    .any { it.id == 9L }
            }
        }

    @Test
    fun `a change to a job on the phone shows at once, and the app announces nothing by itself`() =
        runTest {
            connected()

            jobs.api.dispatcherChanges(1) { it.copy(title = "Moved to the afternoon") }
            send(LiveEvent.JobChanged(1))
            eventually("the change shows") {
                jobs.repo
                    .observeJob(1)
                    .first()
                    ?.title == "Moved to the afternoon"
            }
            settle()
            assertTrue("the API says what to announce", notifications().isEmpty())
        }

    @Test
    fun `the API's notification is shown as it was sent, and opens its job`() =
        runTest {
            connected()

            send(
                LiveEvent.Notification(
                    title = "Job cancelled: Boiler annual service",
                    body = "Hotel Vereya Garden · 3 Dec, 09:00–11:00",
                    data = mapOf(PushRouting.TYPE to "job.cancelled", PushRouting.JOB_ID to "1"),
                ),
            )
            eventually("a notification is shown") { notifications().isNotEmpty() }

            val notification = notifications().single()
            assertEquals(
                "Job cancelled: Boiler annual service",
                notification.extras.getString(Notification.EXTRA_TITLE),
            )
            assertEquals(
                "Hotel Vereya Garden · 3 Dec, 09:00–11:00",
                notification.extras.getCharSequence(Notification.EXTRA_TEXT).toString(),
            )
            val tap = shadowOf(notification.contentIntent).savedIntent
            assertEquals("job.cancelled", tap.getStringExtra(PushRouting.TYPE))
            assertEquals("1", tap.getStringExtra(PushRouting.JOB_ID))
        }

    @Test
    fun `a job taken back leaves the phone`() =
        runTest {
            backgroundScope.launch { liveJobs.run(open) }
            send(LiveEvent.Connected)
            eventually("job 1 is on the phone") { jobs.repo.observeJob(1).first() != null }

            jobs.api.jobs.remove(1)
            send(LiveEvent.JobChanged(1))
            eventually("job 1 is gone") { jobs.repo.observeJob(1).first() == null }
            assertNull(
                jobs.repo
                    .observeDay()
                    .first()
                    .today
                    .firstOrNull { it.id == 1L },
            )
        }
}
