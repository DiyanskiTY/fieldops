package com.palovtech.fieldops.jobs

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import androidx.work.ListenableWorker
import androidx.work.WorkerFactory
import androidx.work.WorkerParameters
import androidx.work.testing.TestListenableWorkerBuilder
import com.palovtech.fieldops.core.api.ApiException
import com.palovtech.fieldops.core.api.JobStatus
import com.palovtech.fieldops.core.auth.Session
import com.palovtech.fieldops.shift.ShiftTracker
import com.palovtech.fieldops.support.RecordingSends
import com.palovtech.fieldops.support.TestDataStores
import com.palovtech.fieldops.support.TestJobs
import com.palovtech.fieldops.support.sampleJob
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withTimeout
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
import kotlin.time.Duration.Companion.seconds

/** The background worker that sends the outbox, on a real JobRepository (in-memory Room, fake API). */
@RunWith(RobolectricTestRunner::class)
class OutboxWorkerTest {
    @get:Rule val temp = TemporaryFolder()

    @get:Rule val stores = TestDataStores()

    private val context: Context = ApplicationProvider.getApplicationContext()
    private lateinit var jobs: TestJobs
    private lateinit var shift: ShiftTracker

    @Before
    fun setUp() {
        // Only the worker sends here.
        jobs = TestJobs(temp.root, stores, sends = RecordingSends())
        shift = ShiftTracker(stores.open("shift"), jobs.api, jobs.session, RecordingSends(), jobs.clock)
        runBlocking {
            jobs.signIn()
            jobs.api.jobs[1] = sampleJob(1)
            jobs.repo.refresh()
            // Queued while offline: nothing goes until the worker runs.
            jobs.api.offline = true
            jobs.repo.submit(1, JobChange.Start)
            jobs.api.offline = false
        }
    }

    @After
    fun tearDown() = jobs.close()

    private fun worker(session: Session = jobs.session): OutboxWorker =
        TestListenableWorkerBuilder<OutboxWorker>(context)
            .setWorkerFactory(
                object : WorkerFactory() {
                    override fun createWorker(
                        appContext: Context,
                        workerClassName: String,
                        workerParameters: WorkerParameters,
                    ): ListenableWorker = OutboxWorker(appContext, workerParameters, session, jobs.repo, shift)
                },
            ).build()

    private suspend fun pending() =
        jobs.repo
            .observeJob(1)
            .first()
            ?.pendingChanges

    @Test
    fun `sends what waits, and is done`() =
        runTest {
            assertEquals(ListenableWorker.Result.success(), worker().doWork())
            assertEquals(0, pending())
            assertEquals(
                JobStatus.EN_ROUTE,
                jobs.api.jobs
                    .getValue(1)
                    .status,
            )
        }

    @Test
    fun `offline or with the API failing, tries again later`() =
        runTest {
            jobs.api.offline = true
            assertEquals(ListenableWorker.Result.retry(), worker().doWork())
            jobs.api.offline = false
            jobs.api.failOnce["act"] = ApiException(503, "UPSTREAM_UNAVAILABLE", "Try again")
            assertEquals(ListenableWorker.Result.retry(), worker().doWork())
            assertEquals(1, pending())
        }

    @Test
    fun `also tells the API of a shift started or ended offline`() =
        runTest {
            jobs.api.offline = true
            shift.start()
            jobs.api.offline = false
            assertEquals(ListenableWorker.Result.success(), worker().doWork())
            assertTrue(jobs.api.onShift)

            jobs.api.offline = true
            shift.stop()
            jobs.api.offline = false
            jobs.api.failOnce["shift"] = ApiException(503, "UPSTREAM_UNAVAILABLE", "Try again")
            assertEquals(ListenableWorker.Result.retry(), worker().doWork())
            assertEquals(ListenableWorker.Result.success(), worker().doWork())
            assertFalse(jobs.api.onShift)
        }

    @Test
    fun `tells a shift's end without waiting for the changes queued before it`() =
        runTest {
            jobs.api.offline = true
            shift.start()
            shift.stop()
            jobs.api.offline = false
            val stopTold = CompletableDeferred<Unit>()
            jobs.api.onCall["shift stop"] = { stopTold.complete(Unit) }
            // A slow upload: the job's change goes only once the shift's end has been told.
            jobs.api.onCall["act"] = { withTimeout(5.seconds) { stopTold.await() } }
            assertEquals(ListenableWorker.Result.success(), worker().doWork())
            assertEquals(0, pending())
        }

    @Test
    fun `with the session expired, the changes wait for the next sign-in`() =
        runTest {
            jobs.api.failOnce["act"] = ApiException(401, ApiException.UNAUTHORIZED, "Sign in again")
            assertEquals(ListenableWorker.Result.success(), worker().doWork())
            assertEquals(1, pending())
        }

    @Test
    fun `started with the app's process, it sends once the session has been read`() =
        runTest {
            // As when the phone starts the app's process for the worker: the session is not read yet,
            // so a request now would carry no token.
            stores.restart()
            val cold = Session(stores.open(), jobs.clock, stores.writes)
            jobs.api.token = { cold.token }
            shift = ShiftTracker(stores.open("shift"), jobs.api, cold, RecordingSends(), jobs.clock)
            val work = async { worker(cold).doWork() }
            runCurrent()
            assertFalse(work.isCompleted)

            cold.load()
            assertEquals(ListenableWorker.Result.success(), work.await())
            assertEquals(0, pending())
        }
}
