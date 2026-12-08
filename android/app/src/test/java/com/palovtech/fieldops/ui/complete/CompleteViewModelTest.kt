package com.palovtech.fieldops.ui.complete

import androidx.compose.ui.geometry.Offset
import androidx.lifecycle.SavedStateHandle
import com.palovtech.fieldops.core.api.JobStatus
import com.palovtech.fieldops.jobs.SubmitResult
import com.palovtech.fieldops.support.MainDispatcherRule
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
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompleteViewModelTest {
    @get:Rule val main = MainDispatcherRule()

    @get:Rule val temp = TemporaryFolder()

    @get:Rule val stores = TestDataStores()

    private lateinit var jobs: TestJobs

    @Before
    fun setUp() {
        jobs = TestJobs(temp.root, stores)
        jobs.api.jobs[1] = sampleJob(1, JobStatus.IN_PROGRESS)
        runBlocking {
            jobs.repo.refresh()
            jobs.repo.saveNotes(1, "Replaced the filter.")
        }
    }

    @After
    fun tearDown() = jobs.close()

    private fun open() = CompleteViewModel(SavedStateHandle(mapOf("jobId" to 1L)), jobs.repo)

    private fun CompleteViewModel.sign() {
        signature.begin(Offset(10f, 10f))
        signature.extend(Offset(120f, 40f))
    }

    @Test
    fun `the form starts from the job's notes, and needs a name and a signature`() =
        runTest {
            val vm = open()
            val state = vm.state.first { it.jobTitle.isNotEmpty() }
            assertEquals("Job 1", state.jobTitle)
            assertEquals("Customer 1", state.customerName)
            assertEquals("Replaced the filter.", vm.notes(state))
            assertFalse(vm.canSubmit(state))

            vm.onSignerNameChange("Ivan Petrov")
            assertFalse(vm.canSubmit(vm.state.value))
            vm.sign()
            assertTrue(vm.canSubmit(vm.state.first { it.signed }))
        }

    @Test
    fun `a name longer than the API takes is refused before sending`() =
        runTest {
            val vm = open()
            vm.sign()
            vm.onSignerNameChange("x".repeat(121))
            val state = vm.state.first { it.signed }
            assertTrue(vm.nameTooLong)
            assertFalse(vm.canSubmit(state))
        }

    @Test
    fun `a signed completion goes to the API with the notes and the signature`() =
        runTest {
            val vm = open()
            vm.state.first { it.jobTitle.isNotEmpty() }
            vm.onSignerNameChange("  Ivan Petrov ")
            vm.sign()
            vm.state.first { vm.canSubmit(it) }

            vm.submit()
            // Saved on the phone: the screen can close at once; the sender takes it to the API.
            assertEquals(SubmitResult.QUEUED, vm.state.first { it.result != null }.result)
            jobs.repo.observeJob(1).first { it?.pendingChanges == 0 }
            val done = jobs.api.jobs.getValue(1)
            assertEquals(JobStatus.DONE, done.status)
            assertEquals("Ivan Petrov", done.report?.signerName)
            assertEquals("Replaced the filter.", done.report?.notes)
        }

    @Test
    fun `offline the completion waits on the phone`() =
        runTest {
            jobs.api.offline = true
            val vm = open()
            vm.onSignerNameChange("Ivan Petrov")
            vm.sign()
            vm.state.first { vm.canSubmit(it) }

            vm.submit()
            assertEquals(SubmitResult.QUEUED, vm.state.first { it.result != null }.result)
            val job = jobs.repo.observeJob(1).first()
            assertEquals(JobStatus.DONE, job?.status)
            assertEquals(1, job?.pendingChanges)
        }

    @Test
    fun `notes typed here are kept as the draft`() =
        runTest {
            val vm = open()
            vm.state.first { it.jobTitle.isNotEmpty() }
            vm.onNotesChange("Replaced the filter and the seal.")
            jobs.repo.observeJob(1).first { it?.notes == "Replaced the filter and the seal." }
        }
}
