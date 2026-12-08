package com.palovtech.fieldops.ui.today

import com.palovtech.fieldops.core.auth.AuthRepository
import com.palovtech.fieldops.core.auth.SessionState
import com.palovtech.fieldops.jobs.JobChange
import com.palovtech.fieldops.push.DeviceRegistration
import com.palovtech.fieldops.push.PushOff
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
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class TodayViewModelTest {
    @get:Rule val main = MainDispatcherRule()

    @get:Rule val temp = TemporaryFolder()

    @get:Rule val stores = TestDataStores()

    private lateinit var jobs: TestJobs
    private lateinit var vm: TodayViewModel

    @Before
    fun setUp() {
        jobs = TestJobs(temp.root, stores)
        runBlocking { jobs.signIn() }
        jobs.api.jobs[1] = sampleJob(1)
        val auth =
            AuthRepository(
                jobs.api,
                jobs.session,
                jobs.repo::clear,
                DeviceRegistration(jobs.api, PushOff),
                jobs.shift,
                stores.writes,
            )
        vm = TodayViewModel(jobs.repo, auth, jobs.session, jobs.shift)
    }

    @After
    fun tearDown() = jobs.close()

    private suspend fun stateWhere(check: (TodayUiState) -> Boolean): TodayUiState = vm.state.first(check)

    @Test
    fun `a refresh shows the technician's day under their name`() =
        runTest {
            vm.refresh()
            val state = stateWhere { it.day?.today?.isNotEmpty() == true && !it.refreshing }
            assertEquals("Georgi Ivanov", state.userName)
            assertEquals(listOf(1L), state.day?.today?.map { it.id })
            assertNull(state.message)
        }

    @Test
    fun `offline, the saved jobs stay and the screen says so once`() =
        runTest {
            vm.refresh()
            stateWhere { it.day?.today?.isNotEmpty() == true && !it.refreshing }
            jobs.api.offline = true

            vm.refresh()
            val state = stateWhere { it.message != null }
            assertEquals(TodayMessage.Offline, state.message)
            assertEquals(listOf(1L), state.day?.today?.map { it.id })
            vm.messageShown()
            stateWhere { it.message == null }
        }

    @Test
    fun `a refused change is listed until it is dismissed`() =
        runTest {
            jobs.repo.refresh()
            jobs.api.offline = true
            jobs.repo.submit(1, JobChange.Start)
            jobs.api.offline = false
            jobs.api.dispatcherChanges(1) { it.copy(title = "Moved") }

            vm.refresh()
            val notice = stateWhere { it.notices.isNotEmpty() }.notices.single()
            assertEquals(1L, notice.jobId)
            vm.dismissNotice(notice.id)
            stateWhere { it.notices.isEmpty() }
        }

    @Test
    fun `jobs with unsent changes are counted for the sign-out warning`() =
        runTest {
            jobs.repo.refresh()
            jobs.api.offline = true
            jobs.repo.submit(1, JobChange.Start)

            assertEquals(1, stateWhere { it.jobsWithUnsentChanges > 0 }.jobsWithUnsentChanges)
        }

    @Test
    fun `signing out forgets the jobs and the session`() =
        runTest {
            jobs.repo.refresh()
            vm.signOut()

            jobs.session.state.first { it is SessionState.SignedOut }
            assertTrue(
                jobs.repo
                    .observeDay()
                    .first()
                    .isEmpty,
            )
        }

    @Test
    fun `a job taken back is still said after the refresh that follows the notification`() =
        runTest {
            vm.showTakenBack()
            vm.refresh()
            val state = stateWhere { it.day?.today?.isNotEmpty() == true && !it.refreshing }
            assertEquals(TodayMessage.TakenBack, state.message)
        }

    @Test
    fun `a job taken back is said once`() =
        runTest {
            vm.showTakenBack()
            assertEquals(TodayMessage.TakenBack, stateWhere { it.message != null }.message)
            vm.messageShown()
            stateWhere { it.message == null }
        }

    @Test
    fun `the shift starts and ends from the list`() =
        runTest {
            vm.startShift()
            vm.state.first { it.onShift }

            vm.endShift()
            vm.state.first { !it.onShift }
        }
}
