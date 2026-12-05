package com.palovtech.fieldops.support

import com.palovtech.fieldops.core.api.CustomerRef
import com.palovtech.fieldops.core.api.JobDetailDto
import com.palovtech.fieldops.core.api.JobStatus
import com.palovtech.fieldops.core.api.PersonRef
import com.palovtech.fieldops.core.api.Priority
import com.palovtech.fieldops.core.api.Role
import com.palovtech.fieldops.core.api.SiteDto
import com.palovtech.fieldops.core.api.UserDto
import com.palovtech.fieldops.jobs.TechnicianFlow
import java.time.Instant

val TECH = UserDto(2, "Georgi Ivanov", "tech1@fieldops.local", Role.TECHNICIAN)
val OTHER_TECH = UserDto(3, "Nikolay Dimitrov", "tech2@fieldops.local", Role.TECHNICIAN)
val DISPATCHER = UserDto(1, "Maria Petrova", "dispatcher@fieldops.local", Role.DISPATCHER)

/** A job of [TECH]'s, as the API sends it, with the technician's allowed actions for its status. */
fun sampleJob(
    id: Long,
    status: JobStatus = JobStatus.ASSIGNED,
    start: Instant = Instant.parse("2026-12-04T07:00:00Z"),
    hours: Long = 2,
    title: String = "Job $id",
    updatedAt: String = "2026-12-04T06:00:00.000Z",
): JobDetailDto =
    JobDetailDto(
        id = id,
        title = title,
        description = null,
        status = status,
        priority = Priority.NORMAL,
        windowStart = start,
        windowEnd = start.plusSeconds(hours * 3600),
        customer = CustomerRef(30 + id, "Customer $id", "+359 42 000 0$id", "ul. Test $id, Stara Zagora"),
        site = SiteDto("ul. Test $id, Stara Zagora", 42.42 + id / 1000.0, 25.62),
        technician = PersonRef(TECH.id, TECH.name),
        updatedAt = updatedAt,
        allowedActions = TechnicianFlow.allowed(status).map { it.wire },
        events = emptyList(),
        photos = emptyList(),
        report = null,
    )

fun JobDetailDto.withStatus(status: JobStatus): JobDetailDto =
    copy(status = status, allowedActions = TechnicianFlow.allowed(status).map { it.wire })
