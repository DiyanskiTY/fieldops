package com.palovtech.fieldops.push

import android.Manifest
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf

/** The job notifications the app shows itself: one per job, ringing for each new piece of news once. */
@RunWith(RobolectricTestRunner::class)
class JobNotificationsTest {
    private val context: Application = ApplicationProvider.getApplicationContext()
    private val tray by lazy { shadowOf(context.getSystemService(NotificationManager::class.java)) }
    private val notifications = JobNotifications(context)

    @Before
    fun setUp() {
        shadowOf(context).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
        notifications.createChannel()
    }

    private fun show(
        title: String,
        type: String,
        jobId: String = "12",
    ) = notifications.show(
        title,
        "Hotel Vereya Garden · 3 Dec, 09:00–11:00",
        mapOf(PushRouting.TYPE to type, PushRouting.JOB_ID to jobId),
    )

    private fun Notification.title() = extras.getCharSequence(Notification.EXTRA_TITLE).toString()

    @Test
    fun `the same message from push and from the live connection is shown once`() {
        show("New job: Boiler annual service", "job.assigned")
        val shown = tray.getNotification(12)

        show("New job: Boiler annual service", "job.assigned")

        assertSame("not posted again, so it does not ring twice", shown, tray.getNotification(12))
    }

    @Test
    fun `news about a job replaces its notification, and rings`() {
        show("New job: Boiler annual service", "job.assigned")
        val first = tray.getNotification(12)

        show("Job cancelled: Boiler annual service", "job.cancelled")

        val news = tray.getNotification(12)
        assertNotSame(first, news)
        assertEquals("Job cancelled: Boiler annual service", news.title())
        assertEquals(
            "rings, though the job's notification was showing",
            0,
            news.flags and Notification.FLAG_ONLY_ALERT_ONCE,
        )
        assertEquals(1, tray.size())
    }

    @Test
    fun `each job has its own notification`() {
        show("Job changed: Boiler annual service", "job.changed", jobId = "12")
        show("Job changed: Install split AC unit", "job.changed", jobId = "9")

        assertEquals(
            listOf("Job changed: Boiler annual service", "Job changed: Install split AC unit"),
            listOf(tray.getNotification(12).title(), tray.getNotification(9).title()),
        )
    }
}
