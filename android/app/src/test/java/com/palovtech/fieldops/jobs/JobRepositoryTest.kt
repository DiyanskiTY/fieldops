package com.palovtech.fieldops.jobs

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.palovtech.fieldops.core.api.ApiException
import com.palovtech.fieldops.core.api.EventDto
import com.palovtech.fieldops.core.api.EventKind
import com.palovtech.fieldops.core.api.FileLinks
import com.palovtech.fieldops.core.api.JobAction
import com.palovtech.fieldops.core.api.JobDetailDto
import com.palovtech.fieldops.core.api.JobStatus
import com.palovtech.fieldops.core.api.PersonRef
import com.palovtech.fieldops.core.api.PhotoDto
import com.palovtech.fieldops.core.db.ChangeKind
import com.palovtech.fieldops.core.db.FieldOpsDatabase
import com.palovtech.fieldops.core.db.NoticeReason
import com.palovtech.fieldops.support.FakeFieldOpsApi
import com.palovtech.fieldops.support.RecordingSends
import com.palovtech.fieldops.support.TestClock
import com.palovtech.fieldops.support.sampleJob
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File
import java.time.Instant
import java.util.concurrent.CopyOnWriteArrayList

/** JobRepository through its interface: in-memory Room, a fake API, 4 Dec 2026 10:00 in Stara Zagora. */
@RunWith(RobolectricTestRunner::class)
class JobRepositoryTest {
    @get:Rule val temp = TemporaryFolder()

    private val clock = TestClock(Instant.parse("2026-12-04T08:00:00Z"))
    private val api = FakeFieldOpsApi()
    private val sends = RecordingSends()
    private lateinit var db: FieldOpsDatabase
    private lateinit var files: File
    private lateinit var repo: JobRepository

    @Before
    fun setUp() {
        db =
            Room
                .inMemoryDatabaseBuilder(
                    ApplicationProvider.getApplicationContext(),
                    FieldOpsDatabase::class.java,
                ).build()
        files = temp.newFolder("files")
        repo = JobRepository(db, api, clock, files, FileLinks("http://10.0.2.2:3200/api/"), sends)
    }

    @After
    fun tearDown() = db.close()

    private fun serve(vararg jobs: JobDetailDto) = jobs.forEach { api.jobs[it.id] = it }

    private suspend fun screen(id: Long): JobScreen = checkNotNull(repo.observeJob(id).first()) { "no job $id" }

    private suspend fun day(): TechnicianDay = repo.observeDay().first()

    private fun capture(name: String = "capture.jpg"): File =
        temp.newFile(name).apply { writeBytes(byteArrayOf(1, 2, 3)) }

    private fun storedFiles(): List<String> =
        files
            .walkTopDown()
            .filter { it.isFile }
            .map { it.name }
            .toList()

    private fun acts() =
        api.calls.filter { it.startsWith("act") || it.startsWith("photo") || it.startsWith("complete") }

    @Test
    fun `a refresh brings the outstanding jobs, today and the days coming up`() =
        runTest {
            serve(
                sampleJob(1, JobStatus.EN_ROUTE, start = Instant.parse("2026-12-02T07:00:00Z")),
                sampleJob(2),
                sampleJob(3, start = Instant.parse("2026-12-06T07:00:00Z")),
                sampleJob(4, JobStatus.DONE, start = Instant.parse("2026-12-02T07:00:00Z")),
            )

            assertEquals(RefreshResult.Done, repo.refresh())
            val day = day()
            assertEquals(listOf(1L), day.outstanding.map { it.id })
            assertEquals(listOf(2L), day.today.map { it.id })
            assertEquals(
                listOf(3L),
                day.comingUp
                    .single()
                    .jobs
                    .map { it.id },
            )
            assertNull("a past finished job is not loaded", repo.observeJob(4).first())
        }

    @Test
    fun `jobs the API no longer lists leave the phone`() =
        runTest {
            serve(sampleJob(1), sampleJob(2))
            repo.refresh()
            api.jobs.remove(2)

            repo.refresh()
            assertEquals(listOf(1L), day().today.map { it.id })
        }

    @Test
    fun `a start shows at once, then as the API answered it`() =
        runTest {
            serve(sampleJob(1))
            repo.refresh()

            assertEquals(SubmitResult.QUEUED, repo.submit(1, JobChange.Start))
            assertEquals("sending is asked for at once", 1, sends.requests)
            val waiting = screen(1)
            assertEquals(JobStatus.EN_ROUTE, waiting.status)
            assertEquals(setOf(TechnicianAction.ARRIVE), waiting.allowed)
            assertEquals(1, waiting.pendingChanges)
            assertTrue("nothing goes before the sender runs", acts().isEmpty())

            assertEquals(SendResult.ALL_SENT, repo.sendQueued())
            assertEquals(0, screen(1).pendingChanges)
            assertEquals(JobStatus.EN_ROUTE, api.jobs.getValue(1).status)

            // The next change carries the API's new updatedAt.
            repo.submit(1, JobChange.Arrive)
            assertEquals(SendResult.ALL_SENT, repo.sendQueued())
            assertEquals(JobStatus.IN_PROGRESS, api.jobs.getValue(1).status)
            assertTrue(repo.observeNotices().first().isEmpty())
        }

    @Test
    fun `offline, changes wait on the phone in order and go at the next refresh`() =
        runTest {
            serve(sampleJob(1))
            repo.refresh()
            api.offline = true

            assertEquals(SubmitResult.QUEUED, repo.submit(1, JobChange.Start))
            assertEquals(SubmitResult.QUEUED, repo.submit(1, JobChange.Arrive))
            val waiting = screen(1)
            assertEquals(JobStatus.IN_PROGRESS, waiting.status)
            assertEquals(2, waiting.pendingChanges)
            assertEquals(setOf(TechnicianAction.COMPLETE), waiting.allowed)
            assertTrue(day().today.single().pending)
            assertEquals(RefreshResult.Offline, repo.refresh())

            api.offline = false
            api.calls.clear()
            assertEquals(RefreshResult.Done, repo.refresh())
            assertEquals(listOf("act 1 START", "act 1 ARRIVE"), acts())
            assertEquals(JobStatus.IN_PROGRESS, api.jobs.getValue(1).status)
            assertEquals(0, screen(1).pendingChanges)
            assertFalse(day().today.single().pending)
        }

    @Test
    fun `a change whose answer was lost is sent again and applied once`() =
        runTest {
            serve(sampleJob(1))
            repo.refresh()
            api.loseNextAnswer = true

            repo.submit(1, JobChange.Start)
            assertEquals(SendResult.RETRY_LATER, repo.sendQueued())
            assertEquals("the API applied it", JobStatus.EN_ROUTE, api.jobs.getValue(1).status)

            assertEquals(RefreshResult.Done, repo.refresh())
            assertEquals(2, acts().size)
            assertEquals(JobStatus.EN_ROUTE, screen(1).status)
            assertEquals(0, screen(1).pendingChanges)
            assertTrue(repo.observeNotices().first().isEmpty())
        }

    @Test
    fun `while a photo is sent, the job screen shows it once at every moment`() =
        runTest {
            serve(sampleJob(1, JobStatus.IN_PROGRESS))
            repo.refresh(1)
            // Room tells its observers on its own threads.
            val seen = CopyOnWriteArrayList<List<JobPhoto>>()
            backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) {
                repo.observeJob(1).collect { seen += it?.photos.orEmpty() }
            }

            repo.submit(1, JobChange.AddPhoto(capture(), clock.instant()))
            repo.sendQueued()
            withContext(Dispatchers.Default) {
                withTimeout(5_000) { while (seen.last().singleOrNull() !is JobPhoto.Sent) delay(10) }
            }

            // Sending writes the job and empties its queue in one transaction: no screen sees half of it.
            val sinceAdded = seen.dropWhile { it.isEmpty() }
            assertTrue("the photo, once in each screen: $sinceAdded", sinceAdded.all { it.size == 1 })
        }

    @Test
    fun `photos reach the API before the completion that follows them`() =
        runTest {
            serve(sampleJob(1, JobStatus.IN_PROGRESS))
            repo.refresh(1)
            api.offline = true
            val shot = capture()

            assertEquals(
                SubmitResult.QUEUED,
                repo.submit(1, JobChange.AddPhoto(shot, Instant.parse("2026-12-04T08:10:00Z"))),
            )
            assertFalse("the photo moved into the app's folder", shot.exists())
            assertTrue(screen(1).photos.single() is JobPhoto.Waiting)
            assertEquals(
                SubmitResult.QUEUED,
                repo.submit(1, JobChange.Complete("Ivan Petrov", "Replaced the filter.", byteArrayOf(9))),
            )
            assertEquals(JobStatus.DONE, screen(1).status)
            assertEquals(emptySet<TechnicianAction>(), screen(1).allowed)

            api.offline = false
            api.calls.clear()
            assertEquals(RefreshResult.Done, repo.refresh())
            assertEquals(2, acts().size)
            assertTrue(acts()[0].startsWith("photo 1"))
            assertEquals("complete 1", acts()[1])
            val done = screen(1)
            assertEquals(JobStatus.DONE, done.status)
            val photo = done.photos.single()
            assertTrue(photo is JobPhoto.Sent)
            assertTrue((photo as JobPhoto.Sent).url.startsWith("http://10.0.2.2:3200/api/files/photos/1/"))
            assertEquals("Ivan Petrov", done.report?.signerName)
            assertEquals("Replaced the filter.", done.report?.notes)
            assertEquals("sent files are deleted", emptyList<String>(), storedFiles())
        }

    @Test
    fun `a change the dispatcher overtook is dropped with what followed, and the technician is told`() =
        runTest {
            serve(sampleJob(1))
            repo.refresh()
            api.offline = true
            repo.submit(1, JobChange.Start)
            repo.submit(1, JobChange.Arrive)
            api.dispatcherChanges(1) { it.copy(title = "Boiler service (moved)") }

            api.offline = false
            assertEquals(RefreshResult.Done, repo.refresh())
            val notice = repo.observeNotices().first().single()
            assertEquals(1L, notice.jobId)
            assertEquals(ChangeKind.START, notice.change)
            assertEquals(NoticeReason.CHANGED, notice.reason)
            assertEquals(1, notice.alsoDropped)
            val job = screen(1)
            assertEquals(JobStatus.ASSIGNED, job.status)
            assertEquals("Boiler service (moved)", job.title)
            assertEquals(0, job.pendingChanges)
            assertEquals(listOf(notice), job.notices)
            assertTrue(day().today.single().hasNotice)

            repo.dismissNotice(notice.id)
            assertTrue(repo.observeNotices().first().isEmpty())
            assertFalse(day().today.single().hasNotice)
        }

    @Test
    fun `a photo whose file is gone is dropped with what followed it, and the technician is told`() =
        runTest {
            serve(sampleJob(1, JobStatus.IN_PROGRESS))
            repo.refresh(1)
            api.offline = true
            repo.submit(1, JobChange.AddPhoto(capture(), clock.instant()))
            repo.submit(1, JobChange.Complete("Ivan Petrov", null, byteArrayOf(9)))
            // Cleared by the phone or a cleaner app while it waited.
            files.walkTopDown().filter { it.extension == "jpg" }.forEach { it.delete() }

            api.offline = false
            api.calls.clear()
            assertEquals(RefreshResult.Done, repo.refresh())
            val notice = repo.observeNotices().first().single()
            assertEquals(ChangeKind.PHOTO, notice.change)
            assertEquals(NoticeReason.LOST, notice.reason)
            assertEquals(1, notice.alsoDropped)
            assertTrue("nothing was sent", acts().isEmpty())
            assertEquals(0, screen(1).pendingChanges)
            assertEquals(JobStatus.IN_PROGRESS, screen(1).status)
        }

    @Test
    fun `a job taken away while a change waited leaves the phone, and the technician is told`() =
        runTest {
            serve(sampleJob(1))
            repo.refresh()
            api.offline = true
            repo.submit(1, JobChange.Start)
            api.jobs.remove(1)

            api.offline = false
            assertEquals(RefreshResult.Done, repo.refresh())
            assertEquals(
                NoticeReason.NOT_YOURS,
                repo
                    .observeNotices()
                    .first()
                    .single()
                    .reason,
            )
            assertNull(repo.observeJob(1).first())
            assertTrue(day().today.isEmpty())
        }

    @Test
    fun `a job taken away stays while a change made meanwhile waits, and each refusal names the job`() =
        runTest {
            serve(sampleJob(1))
            repo.refresh()
            api.offline = true
            repo.submit(1, JobChange.Start)
            api.jobs.remove(1)
            api.offline = false
            api.onCall["job 1"] = {
                // While the refused start's job is loaded again, the technician taps Start once more.
                backgroundScope.launch { repo.submit(1, JobChange.Start) }
                repo.observeJob(1).first { it?.pendingChanges == 1 }
            }

            repo.refresh()

            val notices = repo.observeNotices().first()
            assertEquals(listOf("Job 1", "Job 1"), notices.map { it.jobTitle })
            assertNull(repo.observeJob(1).first())
        }

    @Test
    fun `a job in a status of a newer API is listed, and offers nothing to do`() =
        runTest {
            serve(
                sampleJob(1).copy(
                    status = JobStatus.UNKNOWN,
                    allowedActions = listOf(JobAction.UNKNOWN, JobAction.START),
                ),
            )
            repo.refresh()

            val job = screen(1)
            assertEquals(JobStatus.UNKNOWN, job.status)
            assertEquals(emptySet<TechnicianAction>(), job.allowed)
            assertEquals(SubmitResult.NOT_ALLOWED, repo.submit(1, JobChange.Start))
            assertEquals(listOf(1L), day().today.map { it.id })
        }

    @Test
    fun `an older copy of a job never replaces a newer one`() =
        runTest {
            serve(sampleJob(1))
            repo.refresh()
            api.listSnapshot = api.jobs.toMap()
            repo.submit(1, JobChange.Start)

            repo.refresh()
            assertEquals(JobStatus.EN_ROUTE, screen(1).status)
        }

    @Test
    fun `a load never replaces a job whose change is still queued`() =
        runTest {
            serve(sampleJob(1))
            repo.refresh()
            api.whileListing = {
                // While the day loads, the dispatcher edits the job and the technician taps Start
                // (on the copy from before the edit).
                api.dispatcherChanges(1) { it.copy(title = "Boiler service (moved)") }
                backgroundScope.launch { repo.submit(1, JobChange.Start) }
                repo.observeJob(1).first { it?.pendingChanges == 1 }
            }

            repo.refresh()
            repo.sendQueued()

            // The load left the job alone, so the start goes with the updatedAt the technician saw
            // and the API sees the conflict. (Had the load replaced the job, the start would pass.)
            val notice = repo.observeNotices().first { it.isNotEmpty() }.single()
            assertEquals(NoticeReason.CHANGED, notice.reason)
            assertEquals(JobStatus.ASSIGNED, api.jobs.getValue(1).status)
            assertEquals("Boiler service (moved)", screen(1).title)
        }

    @Test
    fun `a change the job's status does not allow is not saved`() =
        runTest {
            serve(sampleJob(1))
            repo.refresh()
            val shot = capture()

            assertEquals(SubmitResult.NOT_ALLOWED, repo.submit(1, JobChange.Arrive))
            assertEquals(SubmitResult.NOT_ALLOWED, repo.submit(1, JobChange.AddPhoto(shot, clock.instant())))
            assertEquals(SubmitResult.NOT_ALLOWED, repo.submit(99, JobChange.Start))
            assertEquals(0, screen(1).pendingChanges)
            assertTrue(acts().isEmpty())
            assertFalse("a photo the job does not take is not kept", shot.exists())
            assertTrue(storedFiles().isEmpty())
        }

    @Test
    fun `a change the API keeps failing does not stop the jobs from loading`() =
        runTest {
            serve(sampleJob(1), sampleJob(2))
            repo.refresh()
            api.failOnce["act"] = ApiException(503, "UPSTREAM_UNAVAILABLE", "Try again")
            assertEquals(SubmitResult.QUEUED, repo.submit(1, JobChange.Start))
            api.dispatcherChanges(2) { it.copy(title = "Moved to the afternoon") }

            api.failOnce["act"] = ApiException(503, "UPSTREAM_UNAVAILABLE", "Try again")
            assertEquals(RefreshResult.Failed("Try again"), repo.refresh())
            assertEquals("Moved to the afternoon", screen(2).title)
            assertEquals("the waiting change stays on top", JobStatus.EN_ROUTE, screen(1).status)
            assertEquals(1, screen(1).pendingChanges)

            api.failOnce["act"] = ApiException(503, "UPSTREAM_UNAVAILABLE", "Try again")
            assertEquals(RefreshResult.Failed("Try again"), repo.refresh(2))
        }

    @Test
    fun `an expired session or a server error keeps the change for later`() =
        runTest {
            serve(sampleJob(1))
            repo.refresh()

            repo.submit(1, JobChange.Start)
            api.failOnce["act"] = ApiException(503, "UPSTREAM_UNAVAILABLE", "Try again")
            assertEquals(SendResult.RETRY_LATER, repo.sendQueued())
            api.failOnce["act"] = ApiException(401, ApiException.UNAUTHORIZED, "Sign in again")
            assertEquals(SendResult.SIGNED_OUT, repo.sendQueued())
            api.offline = true
            assertEquals(SendResult.RETRY_LATER, repo.sendQueued())
            api.offline = false
            api.failOnce["act"] = ApiException(401, ApiException.UNAUTHORIZED, "Sign in again")
            assertEquals(RefreshResult.SessionExpired, repo.refresh())
            assertEquals(1, screen(1).pendingChanges)

            assertEquals(RefreshResult.Done, repo.refresh())
            assertEquals(0, screen(1).pendingChanges)
            assertTrue(repo.observeNotices().first().isEmpty())
        }

    @Test
    fun `one job's refresh brings its history, photos and report, or removes it`() =
        runTest {
            val takenAt = Instant.parse("2026-12-04T07:40:00Z")
            serve(
                sampleJob(1, JobStatus.IN_PROGRESS).copy(
                    events =
                        listOf(
                            EventDto(
                                31,
                                EventKind.ARRIVE,
                                JobStatus.EN_ROUTE,
                                JobStatus.IN_PROGRESS,
                                PersonRef(2, "Georgi"),
                                null,
                                takenAt,
                            ),
                        ),
                    photos = listOf(PhotoDto(5, "/api/files/photos/1/5.jpg?exp=1&sig=a", takenAt)),
                ),
            )
            repo.refresh()
            assertFalse(screen(1).detailLoaded)

            assertEquals(RefreshResult.Done, repo.refresh(1))
            val job = screen(1)
            assertTrue(job.detailLoaded)
            assertEquals(1, job.events.size)
            assertEquals(
                listOf(JobPhoto.Sent("http://10.0.2.2:3200/api/files/photos/1/5.jpg?exp=1&sig=a", takenAt)),
                job.photos,
            )

            api.jobs.remove(1)
            assertEquals(RefreshResult.Done, repo.refresh(1))
            assertNull(repo.observeJob(1).first())
        }

    @Test
    fun `the notes draft is kept until the completion takes it`() =
        runTest {
            serve(sampleJob(1, JobStatus.IN_PROGRESS))
            repo.refresh()
            repo.saveNotes(1, "Replaced the filter.")
            assertEquals("Replaced the filter.", screen(1).notes)

            repo.submit(1, JobChange.Complete("Ivan Petrov", screen(1).notes, byteArrayOf(9)))
            repo.sendQueued()
            assertEquals("", screen(1).notes)
            assertEquals(
                "Replaced the filter.",
                api.jobs
                    .getValue(1)
                    .report
                    ?.notes,
            )
        }

    @Test
    fun `clearing forgets every job, change, draft, notice and file`() =
        runTest {
            serve(sampleJob(1, JobStatus.IN_PROGRESS), sampleJob(2))
            repo.refresh()
            repo.saveNotes(1, "Draft")
            api.offline = true
            repo.submit(1, JobChange.AddPhoto(capture(), clock.instant()))
            api.offline = false
            api.dispatcherChanges(2) { it }
            api.offline = true
            repo.submit(2, JobChange.Start)
            api.offline = false
            repo.refresh()
            assertEquals(1, repo.observeNotices().first().size)

            repo.clear()
            assertTrue(day().isEmpty)
            assertNull(repo.observeJob(1).first())
            assertTrue(repo.observeNotices().first().isEmpty())
            assertEquals(emptyList<String>(), storedFiles())
        }

    @Test
    fun `clearing leaves no trace of the jobs in the database's files`() =
        runTest {
            val context = ApplicationProvider.getApplicationContext<Context>()
            val onDisk = Room.databaseBuilder(context, FieldOpsDatabase::class.java, "trace.db").build()
            try {
                val repo = JobRepository(onDisk, api, clock, files, FileLinks("http://10.0.2.2:3200/api/"), sends)
                serve(sampleJob(1, title = "Boiler at Ivelina's"))
                repo.refresh()
                repo.saveNotes(1, "Ivelina's boiler leaks")

                repo.clear()
                val dbFiles = checkNotNull(context.getDatabasePath("trace.db").parentFile).listFiles().orEmpty()
                assertTrue(dbFiles.any { it.name == "trace.db" })
                for (file in dbFiles.filter { it.name.startsWith("trace.db") }) {
                    // Deleted rows stay in the write-ahead log's old frames until they are overwritten.
                    assertFalse(file.name, String(file.readBytes(), Charsets.ISO_8859_1).contains("Ivelina"))
                }
            } finally {
                onDisk.close()
            }
        }
}
