package com.palovtech.fieldops

import android.Manifest
import android.app.Application
import android.app.NotificationManager
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.work.Configuration
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.work.testing.SynchronousExecutor
import androidx.work.testing.WorkManagerTestInitHelper
import com.palovtech.fieldops.core.api.FileLinks
import com.palovtech.fieldops.core.auth.Session
import com.palovtech.fieldops.core.db.FieldOpsDatabase
import com.palovtech.fieldops.jobs.JobRepository
import com.palovtech.fieldops.jobs.OutboxWork
import com.palovtech.fieldops.push.JobNotifications
import com.palovtech.fieldops.shift.ShiftTracker
import com.palovtech.fieldops.support.FakeFieldOpsApi
import com.palovtech.fieldops.support.RecordingSends
import com.palovtech.fieldops.support.TestClock
import com.palovtech.fieldops.support.TestDataStores
import com.palovtech.fieldops.support.sampleJob
import com.palovtech.fieldops.ui.camera.CAPTURES_DIR
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import java.io.File
import java.time.Instant

/** What sign-out (or another technician signing in) clears: everything of the technician's on the phone. */
@RunWith(RobolectricTestRunner::class)
class PhoneDataTest {
    @get:Rule val stores = TestDataStores()

    private val context: Application = ApplicationProvider.getApplicationContext()
    private val api = FakeFieldOpsApi()
    private val clock = TestClock(Instant.parse("2026-12-04T08:00:00Z"))
    private lateinit var db: FieldOpsDatabase
    private lateinit var jobs: JobRepository
    private lateinit var shift: ShiftTracker
    private lateinit var workManager: WorkManager

    @Before
    fun setUp() {
        db = Room.inMemoryDatabaseBuilder(context, FieldOpsDatabase::class.java).build()
        jobs = JobRepository(db, api, clock, context.filesDir, FileLinks("http://10.0.2.2:3200/api/")) {}
        WorkManagerTestInitHelper.initializeTestWorkManager(
            context,
            Configuration.Builder().setExecutor(SynchronousExecutor()).build(),
        )
        workManager = WorkManager.getInstance(context)
        val session = Session(stores.open(), clock, stores.writes)
        shift = ShiftTracker(stores.open("shift"), api, session, RecordingSends(), clock)
    }

    @After
    fun tearDown() = db.close()

    @Test
    fun `nothing of the technician's stays, from jobs to photos not handed over yet and notifications in the tray`() =
        runTest {
            api.jobs[1] = sampleJob(1)
            jobs.refresh()
            val capture =
                File(File(context.cacheDir, CAPTURES_DIR).apply { mkdirs() }, "shot.jpg")
                    .apply { writeBytes(byteArrayOf(1, 2, 3)) }
            shadowOf(context).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
            JobNotifications(context).run {
                createChannel()
                show("New job", "Boiler service", mapOf("type" to "job.assigned", "jobId" to "1"))
            }
            val tray = shadowOf(context.getSystemService(NotificationManager::class.java))
            assertEquals(1, tray.allNotifications.size)

            shift.start()
            OutboxWork { workManager }.request()

            PhoneData(jobs, shift, OutboxWork { workManager }, context).clear()

            assertTrue(jobs.observeDay().first().isEmpty)
            assertFalse("the shift is forgotten", shift.onShift.value)
            assertTrue(
                "nothing is left to send",
                workManager
                    .getWorkInfosForUniqueWork(
                        OutboxWork.NAME,
                    ).get()
                    .all { it.state == WorkInfo.State.CANCELLED },
            )
            assertFalse(capture.exists())
            assertTrue("job titles must not stay in the tray", tray.allNotifications.isEmpty())
        }
}
