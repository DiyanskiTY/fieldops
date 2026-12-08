package com.palovtech.fieldops.ui.job

import androidx.lifecycle.SavedStateHandle
import app.cash.turbine.test
import com.palovtech.fieldops.core.api.EventDto
import com.palovtech.fieldops.core.api.EventKind
import com.palovtech.fieldops.core.api.JobStatus
import com.palovtech.fieldops.core.api.PersonRef
import com.palovtech.fieldops.jobs.JobPhoto
import com.palovtech.fieldops.jobs.TechnicianAction
import com.palovtech.fieldops.support.MainDispatcherRule
import com.palovtech.fieldops.support.TestDataStores
import com.palovtech.fieldops.support.TestJobs
import com.palovtech.fieldops.support.sampleJob
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.time.Instant

@RunWith(RobolectricTestRunner::class)
class JobViewModelTest {
    @get:Rule val main = MainDispatcherRule()

    @get:Rule val temp = TemporaryFolder()

    @get:Rule val stores = TestDataStores()

    private lateinit var jobs: TestJobs

    @Before
    fun setUp() {
        jobs = TestJobs(temp.root, stores)
        jobs.api.jobs[1] = sampleJob(1)
        runBlocking { jobs.repo.refresh() }
    }

    @After
    fun tearDown() = jobs.close()

    private fun open(id: Long = 1) = JobViewModel(SavedStateHandle(mapOf("id" to id)), jobs.repo, jobs.shift)

    private suspend fun JobViewModel.stateWhere(check: (JobUiState) -> Boolean): JobUiState = state.first(check)

    @Test
    fun `opening a job loads its history`() =
        runTest {
            val event =
                EventDto(
                    3,
                    EventKind.ASSIGN,
                    JobStatus.NEW,
                    JobStatus.ASSIGNED,
                    PersonRef(1, "Maria"),
                    null,
                    Instant.parse("2026-12-03T10:00:00Z"),
                )
            jobs.api.jobs[1] = sampleJob(1).copy(events = listOf(event))

            val state = open().stateWhere { it.job?.detailLoaded == true && !it.refreshing }
            assertEquals(listOf(event), state.job?.events)
            assertEquals(setOf(TechnicianAction.START), state.job?.allowed)
        }

    @Test
    fun `on shift, start puts the job on the way and opens navigation to the site`() =
        runTest {
            jobs.shift.start()
            val vm = open()
            vm.stateWhere { it.job != null }
            vm.effects.test {
                vm.start()
                assertEquals(JobEffect.Navigate(42.421, 25.62, "Customer 1"), awaitItem())
            }
            val state = vm.stateWhere { it.job?.status == JobStatus.EN_ROUTE }
            assertEquals(setOf(TechnicianAction.ARRIVE), state.job?.allowed)
        }

    @Test
    fun `offline, a start is kept on the phone, the job shows it waiting, and navigation still opens`() =
        runTest {
            jobs.shift.start()
            val vm = open()
            vm.stateWhere { it.job != null && !it.refreshing }
            jobs.api.offline = true
            vm.effects.test {
                vm.start()
                assertEquals(JobEffect.Navigate(42.421, 25.62, "Customer 1"), awaitItem())
            }
            val state = vm.stateWhere { it.job?.pendingChanges == 1 }
            assertEquals(JobStatus.EN_ROUTE, state.job?.status)
        }

    @Test
    fun `arriving puts the job in progress`() =
        runTest {
            jobs.api.jobs[1] = sampleJob(1, JobStatus.EN_ROUTE)
            val vm = open()
            vm.stateWhere { it.job?.status == JobStatus.EN_ROUTE && !it.refreshing }

            vm.arrive()
            val state = vm.stateWhere { it.job?.status == JobStatus.IN_PROGRESS }
            assertEquals(setOf(TechnicianAction.COMPLETE), state.job?.allowed)
        }

    @Test
    fun `typed notes are kept as the job's draft`() =
        runTest {
            jobs.api.jobs[1] = sampleJob(1, JobStatus.IN_PROGRESS)
            val vm = open()
            vm.stateWhere { it.job?.status == JobStatus.IN_PROGRESS }

            vm.onNotesChange("Replaced the filter.")
            assertEquals("the field gets its text back at once", "Replaced the filter.", vm.typedNotes)
            jobs.repo.observeJob(1).first { it?.notes == "Replaced the filter." }
            assertEquals("Replaced the filter.", open().stateWhere { it.job != null }.notes)
        }

    @Test
    fun `a photo the camera saved is added to the job`() =
        runTest {
            jobs.api.jobs[1] = sampleJob(1, JobStatus.IN_PROGRESS)
            val vm = open()
            vm.stateWhere { it.job?.status == JobStatus.IN_PROGRESS && !it.refreshing }
            val shot = temp.newFile("capture.jpg").apply { writeBytes(byteArrayOf(1, 2, 3)) }

            vm.addPhoto(shot.path)
            val state =
                vm.stateWhere { job ->
                    job.job
                        ?.photos
                        .orEmpty()
                        .any { it is JobPhoto.Sent }
                }
            assertEquals(1, state.job?.photos?.size)
            assertEquals(
                1,
                jobs.api.jobs
                    .getValue(1)
                    .photos.size,
            )
        }

    @Test
    fun `a job that is no longer the technician's says so`() =
        runTest {
            jobs.api.jobs.remove(1)
            open().stateWhere { it.missing }
        }

    @Test
    fun `a job the phone did not have is loaded`() =
        runTest {
            jobs.api.jobs[5] = sampleJob(5, start = Instant.parse("2026-12-20T07:00:00Z"))
            val state = open(5).stateWhere { it.job != null }
            assertEquals("Job 5", state.job?.title)
        }

    @Test
    fun `off shift, start offers the shift, and navigation opens once it is on`() =
        runTest {
            val vm = open()
            vm.stateWhere { it.job != null }
            val toSite = JobEffect.Navigate(42.421, 25.62, "Customer 1")
            vm.start()
            // In the screen's state, not a one-off effect: a rotation keeps the offer.
            assertEquals(toSite, vm.stateWhere { it.shiftOffer != null }.shiftOffer)
            assertEquals(JobStatus.EN_ROUTE, vm.stateWhere { it.job?.status == JobStatus.EN_ROUTE }.job?.status)

            vm.effects.test {
                vm.acceptShift()
                assertEquals(toSite, awaitItem())
            }
            assertTrue("on shift before the maps app covers the screen", jobs.shift.onShift.value)
            assertEquals(null, vm.stateWhere { it.shiftOffer == null }.shiftOffer)
        }

    @Test
    fun `refusing the offer still opens navigation, off shift`() =
        runTest {
            val vm = open()
            vm.stateWhere { it.job != null }
            vm.start()
            vm.stateWhere { it.shiftOffer != null }

            vm.effects.test {
                vm.declineShift()
                assertEquals(JobEffect.Navigate(42.421, 25.62, "Customer 1"), awaitItem())
            }
            assertEquals(false, jobs.shift.onShift.value)
        }
}
