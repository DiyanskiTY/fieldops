package com.palovtech.fieldops.ui.job

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import com.palovtech.fieldops.core.api.JobStatus
import com.palovtech.fieldops.core.api.Priority
import com.palovtech.fieldops.core.db.ChangeKind
import com.palovtech.fieldops.core.db.NoticeReason
import com.palovtech.fieldops.jobs.JobReport
import com.palovtech.fieldops.jobs.JobScreen
import com.palovtech.fieldops.jobs.Notice
import com.palovtech.fieldops.jobs.TechnicianAction
import com.palovtech.fieldops.jobs.TechnicianFlow
import com.palovtech.fieldops.ui.theme.FieldOpsTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.time.Instant
import java.time.ZoneId

@RunWith(RobolectricTestRunner::class)
class JobScreenTest {
    @get:Rule val compose = createComposeRule()

    private val zone = ZoneId.of("Europe/Sofia")

    private fun job(
        status: JobStatus,
        allowed: Set<TechnicianAction> = TechnicianFlow.allowed(status),
        pending: Int = 0,
        report: JobReport? = null,
        notices: List<Notice> = emptyList(),
    ) = JobScreen(
        id = 7,
        title = "Boiler annual service",
        description = "Gas boiler in the basement.",
        status = status,
        priority = Priority.HIGH,
        windowStart = Instant.parse("2026-12-04T07:00:00Z"),
        windowEnd = Instant.parse("2026-12-04T09:00:00Z"),
        customerName = "Hotel Vereya",
        customerPhone = "+359 42 600 100",
        customerAddress = "bul. Tsar Simeon Veliki 100",
        siteAddress = "bul. Tsar Simeon Veliki 100",
        siteLat = 42.4251,
        siteLng = 25.6343,
        allowed = allowed,
        photos = emptyList(),
        events = emptyList(),
        report = report,
        notes = "",
        pendingChanges = pending,
        notices = notices,
        detailLoaded = true,
    )

    private fun show(
        state: JobUiState,
        actions: JobActions = JobActions(),
    ) = compose.setContent { FieldOpsTheme { JobContent(state, actions, zone = zone) } }

    @Test
    fun `an assigned job offers start, and nothing else yet`() {
        show(JobUiState(job = job(JobStatus.ASSIGNED)))

        compose.onNodeWithText("Boiler annual service").assertIsDisplayed()
        compose.onNodeWithText("Assigned").assertIsDisplayed()
        compose.onNodeWithText("Fri 4 Dec · 09:00–11:00").assertIsDisplayed()
        compose.onNodeWithText("Start · open navigation").assertIsDisplayed()
        compose.onNodeWithText("I've arrived").assertDoesNotExist()
        compose.onNodeWithText("Complete job").assertDoesNotExist()
        compose.onNodeWithText("Add photo").assertDoesNotExist()
    }

    @Test
    fun `a job in progress takes notes and photos, and completes`() {
        var completed = 0
        var photos = 0
        show(
            JobUiState(job = job(JobStatus.IN_PROGRESS)),
            JobActions(onComplete = { completed++ }, onAddPhoto = { photos++ }),
        )

        compose.onNodeWithText("Complete job").performClick()
        compose.onNodeWithTag("job-list").performScrollToNode(hasText("Add photo"))
        compose.onNodeWithText("Work notes for the report").assertExists()
        compose.onNodeWithText("Add photo").performClick()
        assertEquals(1, completed)
        assertEquals(1, photos)
    }

    @Test
    fun `changes not sent yet are shown on the job`() {
        show(JobUiState(job = job(JobStatus.EN_ROUTE, pending = 1)))
        compose.onNodeWithText("Waiting to send").assertIsDisplayed()
    }

    @Test
    fun `the customer's number opens the dialer`() {
        var called: String? = null
        show(JobUiState(job = job(JobStatus.ASSIGNED)), JobActions(onCall = { called = it }))

        compose.onNodeWithTag("job-list").performScrollToNode(hasText("+359 42 600 100"))
        compose.onNodeWithText("+359 42 600 100").performClick()
        assertEquals("+359 42 600 100", called)
    }

    @Test
    fun `a done job shows its report and opens the PDF`() {
        var opened: String? = null
        val report =
            JobReport(
                signerName = "Ivan Petrov",
                notes = null,
                completedAt = Instant.parse("2026-12-04T08:30:00Z"),
                pdfUrl = "http://10.0.2.2:3200/api/files/reports/7/r.pdf?exp=1&sig=a",
                emailedAt = Instant.parse("2026-12-04T08:31:00Z"),
                emailError = null,
            )
        show(JobUiState(job = job(JobStatus.DONE, report = report)), JobActions(onOpenReport = { opened = it }))

        compose.onNodeWithTag("job-list").performScrollToNode(hasText("Open the report (PDF)"))
        compose.onNodeWithText("Signed by Ivan Petrov, Fri 4 Dec 10:30").assertExists()
        compose.onNodeWithText("Emailed to the customer, Fri 4 Dec 10:31").assertExists()
        compose.onNodeWithText("Open the report (PDF)").performClick()
        assertEquals(report.pdfUrl, opened)
    }

    @Test
    fun `a refused change is explained until dismissed`() {
        var dismissed: Long? = null
        val notice =
            Notice(3, 7, "Boiler annual service", ChangeKind.START, NoticeReason.CHANGED, null, alsoDropped = 1)
        show(
            JobUiState(job = job(JobStatus.ASSIGNED, notices = listOf(notice))),
            JobActions(onDismissNotice = {
                dismissed =
                    it
            }),
        )

        compose.onNodeWithText("Your start on “Boiler annual service” was not applied").assertIsDisplayed()
        compose.onNodeWithText("1 later change to this job was dropped with it.").assertIsDisplayed()
        compose.onNodeWithText("OK").performClick()
        assertEquals(3L, dismissed)
    }

    @Test
    fun `a job that is gone says so`() {
        show(JobUiState(missing = true))
        compose.onNodeWithText("This job is no longer yours, or it was removed.").assertIsDisplayed()
    }
}
