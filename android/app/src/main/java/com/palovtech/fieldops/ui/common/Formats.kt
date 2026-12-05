package com.palovtech.fieldops.ui.common

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Times and days as the app writes them (English, 24-hour, like the dashboard). */
object Formats {
    private val time = DateTimeFormatter.ofPattern("HH:mm", Locale.UK)
    private val day = DateTimeFormatter.ofPattern("EEE d MMM", Locale.UK)

    /** "09:00–11:00", or "Thu 3 Dec 22:00 – Fri 4 Dec 01:00" when the window spans days. */
    fun window(
        start: Instant,
        end: Instant,
        zone: ZoneId,
    ): String {
        val from = start.atZone(zone)
        val to = end.atZone(zone)
        return if (from.toLocalDate() == to.toLocalDate()) {
            "${time.format(from)}–${time.format(to)}"
        } else {
            "${day.format(from)} ${time.format(from)} – ${day.format(to)} ${time.format(to)}"
        }
    }

    fun day(date: LocalDate): String = day.format(date)

    fun time(
        instant: Instant,
        zone: ZoneId,
    ): String = time.format(instant.atZone(zone))

    /** "Fri 4 Dec 09:12". */
    fun moment(
        instant: Instant,
        zone: ZoneId,
    ): String {
        val at = instant.atZone(zone)
        return "${day.format(at)} ${time.format(at)}"
    }
}
