package com.palovtech.fieldops.jobs

import com.palovtech.fieldops.core.api.JobStatus
import com.palovtech.fieldops.core.api.Priority
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/** A job as the technician's lists show it. */
data class JobCard(
    val id: Long,
    val title: String,
    val status: JobStatus,
    val priority: Priority,
    val windowStart: Instant,
    val windowEnd: Instant,
    val customerName: String,
    val siteAddress: String,
    /** Changes the technician made that the API does not have yet. */
    val pending: Boolean = false,
    /** A change of theirs the API refused, which they have not read yet. */
    val hasNotice: Boolean = false,
)

data class ComingDay(
    val date: LocalDate,
    val jobs: List<JobCard>,
)

/**
 * The technician's jobs as the Today screen lists them: still open from earlier days
 * (outstanding), today's, and the next [COMING_UP_DAYS] days, a section per day.
 */
data class TechnicianDay(
    val date: LocalDate,
    val outstanding: List<JobCard>,
    val today: List<JobCard>,
    val comingUp: List<ComingDay>,
) {
    val isEmpty: Boolean get() = outstanding.isEmpty() && today.isEmpty() && comingUp.isEmpty()

    companion object {
        const val COMING_UP_DAYS = 7L
    }
}

/** What the app loads: from the start of today to the end of the last day coming up, in the phone's zone. */
data class DayRange(
    val todayStart: Instant,
    val tomorrowStart: Instant,
    val end: Instant,
)

fun dayRange(
    now: Instant,
    zone: ZoneId,
): DayRange {
    // Local midnights, so a day keeps its 23 or 25 hours when the clocks change.
    val today = now.atZone(zone).toLocalDate()
    return DayRange(
        todayStart = today.atStartOfDay(zone).toInstant(),
        tomorrowStart = today.plusDays(1).atStartOfDay(zone).toInstant(),
        end = today.plusDays(1 + TechnicianDay.COMING_UP_DAYS).atStartOfDay(zone).toInstant(),
    )
}

fun planDay(
    jobs: List<JobCard>,
    now: Instant,
    zone: ZoneId,
): TechnicianDay {
    val range = dayRange(now, zone)
    val sorted = jobs.sortedWith(compareBy({ it.windowStart }, { it.id }))
    return TechnicianDay(
        date = now.atZone(zone).toLocalDate(),
        outstanding = sorted.filter { it.status.isOpen && it.windowEnd <= range.todayStart },
        today = sorted.filter { it.windowStart < range.tomorrowStart && it.windowEnd > range.todayStart },
        comingUp =
            sorted
                .filter { it.windowStart >= range.tomorrowStart && it.windowStart < range.end }
                .groupBy { it.windowStart.atZone(zone).toLocalDate() }
                .map { (date, cards) -> ComingDay(date, cards) },
    )
}
