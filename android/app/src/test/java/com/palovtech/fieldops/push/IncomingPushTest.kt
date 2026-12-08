package com.palovtech.fieldops.push

import android.Manifest
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import androidx.test.core.app.ApplicationProvider
import com.palovtech.fieldops.support.OTHER_TECH
import com.palovtech.fieldops.support.TECH
import com.palovtech.fieldops.support.TestDataStores
import com.palovtech.fieldops.support.TestJobs
import com.palovtech.fieldops.support.sampleJob
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf

/** A push from the API (data only): the app shows it, for the technician signed in only. */
@RunWith(RobolectricTestRunner::class)
class IncomingPushTest {
    @get:Rule val temp = TemporaryFolder()

    @get:Rule val stores = TestDataStores()

    private val context: Application = ApplicationProvider.getApplicationContext()
    private val tray by lazy { shadowOf(context.getSystemService(NotificationManager::class.java)) }
    private lateinit var jobs: TestJobs
    private lateinit var push: IncomingPush

    @Before
    fun setUp() {
        jobs = TestJobs(temp.root, stores)
        runBlocking { jobs.signIn() }
        jobs.api.jobs[1] = sampleJob(1)
        shadowOf(context).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
        push = IncomingPush(jobs.session, JobNotifications(context).apply { createChannel() })
    }

    @After
    fun tearDown() = jobs.close()

    /** As api/src/modules/push/push-sender.ts sends it. */
    private fun message(userId: Long) =
        mapOf(
            PushRouting.TYPE to "job.assigned",
            PushRouting.JOB_ID to "1",
            PushRouting.USER_ID to userId.toString(),
            PushRouting.TITLE to "New job: Job 1",
            PushRouting.BODY to "Customer 1 · 4 Dec, 09:00–11:00",
        )

    @Test
    fun `a push for the technician signed in shows as the app's notification`() =
        runTest {
            assertTrue("for this technician: the jobs load next", push.receive(message(TECH.id)))

            val notification = tray.allNotifications.single()
            assertEquals("New job: Job 1", notification.extras.getString(Notification.EXTRA_TITLE))
            assertEquals(
                "Customer 1 · 4 Dec, 09:00–11:00",
                notification.extras.getCharSequence(Notification.EXTRA_TEXT).toString(),
            )
            val tap = shadowOf(notification.contentIntent).savedIntent
            assertEquals("job.assigned", tap.getStringExtra(PushRouting.TYPE))
            assertEquals("1", tap.getStringExtra(PushRouting.JOB_ID))
        }

    @Test
    fun `after sign-out a push shows nothing, and loads nothing`() =
        runTest {
            jobs.session.signOut()
            assertFalse(push.receive(message(TECH.id)))
            assertTrue(tray.allNotifications.isEmpty())
        }

    @Test
    fun `a push meant for whoever used the phone before shows nothing`() =
        runTest {
            assertFalse(push.receive(message(OTHER_TECH.id)))
            assertTrue(tray.allNotifications.isEmpty())
        }
}
