package com.palovtech.fieldops.jobs

import com.palovtech.fieldops.core.api.JobStatus
import com.palovtech.fieldops.core.api.Priority
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId

class TechnicianDayTest {
    private val sofia = ZoneId.of("Europe/Sofia")

    /** 4 Dec 2026, 12:00 in Stara Zagora (UTC+2). */
    private val now = local("2026-12-04T12:00")

    private fun local(text: String): Instant = LocalDateTime.parse(text).atZone(sofia).toInstant()

    private fun card(
        id: Long,
        start: String,
        end: String,
        status: JobStatus = JobStatus.ASSIGNED,
    ) = JobCard(id, "Job $id", status, Priority.NORMAL, local(start), local(end), "Customer", "Address")

    private fun ids(cards: List<JobCard>) = cards.map { it.id }

    @Test
    fun `jobs go to earlier days, today or coming up`() {
        val day =
            planDay(
                listOf(
                    card(1, "2026-12-02T09:00", "2026-12-02T11:00"),
                    card(2, "2026-12-04T09:00", "2026-12-04T11:00"),
                    card(3, "2026-12-05T09:00", "2026-12-05T11:00"),
                ),
                now,
                sofia,
            )

        assertEquals(LocalDate.parse("2026-12-04"), day.date)
        assertEquals(listOf(1L), ids(day.outstanding))
        assertEquals(listOf(2L), ids(day.today))
        assertEquals(listOf(LocalDate.parse("2026-12-05")), day.comingUp.map { it.date })
        assertEquals(listOf(3L), ids(day.comingUp.single().jobs))
    }

    @Test
    fun `only open jobs of earlier days are outstanding`() {
        val day =
            planDay(
                listOf(
                    card(1, "2026-12-03T09:00", "2026-12-03T11:00", JobStatus.EN_ROUTE),
                    card(2, "2026-12-03T09:00", "2026-12-03T11:00", JobStatus.IN_PROGRESS),
                    card(3, "2026-12-03T09:00", "2026-12-03T11:00", JobStatus.DONE),
                    card(4, "2026-12-03T09:00", "2026-12-03T11:00", JobStatus.CANCELLED),
                ),
                now,
                sofia,
            )
        assertEquals(listOf(1L, 2L), ids(day.outstanding))
        assertTrue(day.today.isEmpty())
    }

    @Test
    fun `today is every job whose window touches today, finished ones included, by start time`() {
        val day =
            planDay(
                listOf(
                    card(1, "2026-12-04T15:00", "2026-12-04T17:00", JobStatus.DONE),
                    card(2, "2026-12-03T22:00", "2026-12-04T01:00"),
                    card(3, "2026-12-04T08:00", "2026-12-04T10:00", JobStatus.CANCELLED),
                    card(4, "2026-12-04T23:30", "2026-12-05T01:00"),
                ),
                now,
                sofia,
            )
        assertEquals(listOf(2L, 3L, 1L, 4L), ids(day.today))
        assertTrue(day.outstanding.isEmpty())
    }

    @Test
    fun `a window that ended exactly at midnight belongs to the day before`() {
        val day = planDay(listOf(card(1, "2026-12-03T22:00", "2026-12-04T00:00")), now, sofia)
        assertEquals(listOf(1L), ids(day.outstanding))
        assertTrue(day.today.isEmpty())
    }

    @Test
    fun `coming up has a section per day for 7 days, and nothing after`() {
        val day =
            planDay(
                listOf(
                    card(1, "2026-12-06T09:00", "2026-12-06T10:00"),
                    card(2, "2026-12-05T14:00", "2026-12-05T15:00"),
                    card(3, "2026-12-05T08:00", "2026-12-05T09:00"),
                    card(4, "2026-12-11T23:00", "2026-12-11T23:59"),
                    card(5, "2026-12-12T00:00", "2026-12-12T02:00"),
                ),
                now,
                sofia,
            )
        assertEquals(
            listOf("2026-12-05", "2026-12-06", "2026-12-11").map(LocalDate::parse),
            day.comingUp.map { it.date },
        )
        assertEquals(listOf(3L, 2L), ids(day.comingUp.first().jobs))
        assertTrue(day.comingUp.none { section -> section.jobs.any { it.id == 5L } })
    }

    @Test
    fun `the range runs from local midnight today to the end of the seventh day after`() {
        val range = dayRange(now, sofia)
        assertEquals(Instant.parse("2026-12-03T22:00:00Z"), range.todayStart)
        assertEquals(Instant.parse("2026-12-04T22:00:00Z"), range.tomorrowStart)
        assertEquals(Instant.parse("2026-12-11T22:00:00Z"), range.end)
    }

    @Test
    fun `days stay local across a clock change`() {
        // Summer time starts on 28 Mar 2027 at 03:00 in Sofia: that day has 23 hours.
        val range = dayRange(local("2027-03-27T12:00"), sofia)
        assertEquals(Instant.parse("2027-03-26T22:00:00Z"), range.todayStart)
        assertEquals("the week ends at local midnight, now UTC+3", Instant.parse("2027-04-03T21:00:00Z"), range.end)

        val onTheDay = local("2027-03-28T20:00")
        val day =
            planDay(
                listOf(
                    card(1, "2027-03-28T23:30", "2027-03-29T00:30"),
                    card(2, "2027-03-29T00:30", "2027-03-29T01:30"),
                ),
                onTheDay,
                sofia,
            )
        assertEquals(listOf(1L), ids(day.today))
        assertEquals(listOf(2L), ids(day.comingUp.single().jobs))
    }

    @Test
    fun `no jobs is an empty day`() {
        assertTrue(planDay(emptyList(), now, sofia).isEmpty)
    }
}
