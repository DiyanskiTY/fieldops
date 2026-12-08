package com.palovtech.fieldops.jobs

import com.palovtech.fieldops.core.api.FileLinks
import com.palovtech.fieldops.core.api.JobAction
import com.palovtech.fieldops.core.api.JobDetailDto
import com.palovtech.fieldops.core.api.JobStatus
import com.palovtech.fieldops.core.api.JobSummaryDto
import com.palovtech.fieldops.core.db.ChangeKind
import com.palovtech.fieldops.core.db.JobEntity
import com.palovtech.fieldops.core.db.JobExtras
import com.palovtech.fieldops.core.db.NoticeEntity
import com.palovtech.fieldops.core.db.OutboxEntity
import com.palovtech.fieldops.core.db.QueuedChange
import java.io.File
import java.time.Instant

/*
 * Between the API's JSON, the rows the app stores and what the screens show. Queued changes are
 * laid over the API's copy here, with the app's copy of the workflow (TechnicianFlow).
 */

internal fun JobSummaryDto.toEntity(extras: JobExtras?): JobEntity =
    JobEntity(
        id = id,
        title = title,
        description = description,
        status = status,
        priority = priority,
        windowStart = windowStart,
        windowEnd = windowEnd,
        customerName = customer.name,
        customerPhone = customer.phone,
        customerAddress = customer.address,
        siteAddress = site.address,
        siteLat = site.lat,
        siteLng = site.lng,
        updatedAt = updatedAt,
        // An action of a newer API is never offered.
        allowedActions = allowedActions - JobAction.UNKNOWN,
        extras = extras,
    )

internal fun JobDetailDto.toEntity(): JobEntity = toSummary().toEntity(JobExtras(events, photos, report))

/** True when the stored copy is newer than a copy the API sent with [updatedAt]: the API's answer is older. */
internal fun JobEntity?.isNewerThan(updatedAt: String): Boolean =
    this != null && Instant.parse(this.updatedAt) > Instant.parse(updatedAt)

internal val QueuedChange.action: TechnicianAction?
    get() =
        when (this) {
            QueuedChange.Start -> TechnicianAction.START
            QueuedChange.Arrive -> TechnicianAction.ARRIVE
            is QueuedChange.Complete -> TechnicianAction.COMPLETE
            is QueuedChange.Photo -> null
        }

internal val QueuedChange.kind: ChangeKind
    get() =
        when (this) {
            QueuedChange.Start -> ChangeKind.START
            QueuedChange.Arrive -> ChangeKind.ARRIVE
            is QueuedChange.Photo -> ChangeKind.PHOTO
            is QueuedChange.Complete -> ChangeKind.COMPLETE
        }

/** The file a queued change carries, deleted once the change is sent or dropped. */
internal val QueuedChange.file: File?
    get() =
        when (this) {
            is QueuedChange.Photo -> File(path)
            is QueuedChange.Complete -> File(signaturePath)
            QueuedChange.Start, QueuedChange.Arrive -> null
        }

/** A job's status and what the technician may do next, with their queued changes applied. */
internal data class Projection(
    val status: JobStatus,
    val allowed: Set<TechnicianAction>,
)

internal fun project(
    job: JobEntity,
    queued: List<OutboxEntity>,
): Projection {
    // A status of a newer API: the app cannot tell what follows it, so it offers nothing.
    if (job.status == JobStatus.UNKNOWN) return Projection(job.status, emptySet())
    if (queued.isEmpty()) {
        // Nothing pending: the API's allowedActions are the authority.
        return Projection(job.status, TechnicianAction.entries.filter { it.wire in job.allowedActions }.toSet())
    }
    val status =
        queued.fold(job.status) { status, entry ->
            entry.change.action?.let { TechnicianFlow.next(status, it) } ?: status
        }
    return Projection(status, TechnicianFlow.allowed(status))
}

internal fun JobEntity.toCard(
    queued: List<OutboxEntity>,
    hasNotice: Boolean,
): JobCard =
    JobCard(
        id = id,
        title = title,
        status = project(this, queued).status,
        priority = priority,
        windowStart = windowStart,
        windowEnd = windowEnd,
        customerName = customerName,
        siteAddress = siteAddress,
        pending = queued.isNotEmpty(),
        hasNotice = hasNotice,
    )

internal fun NoticeEntity.toNotice(): Notice = Notice(id, jobId, jobTitle, change, reason, message, alsoDropped)

internal fun JobEntity.toScreen(
    queued: List<OutboxEntity>,
    notes: String,
    notices: List<Notice>,
    links: FileLinks,
): JobScreen {
    val projection = project(this, queued)
    val sent = extras?.photos.orEmpty().map { JobPhoto.Sent(links.resolve(it.url), it.takenAt) }
    val waiting =
        queued
            .map { it.change }
            .filterIsInstance<QueuedChange.Photo>()
            .map { JobPhoto.Waiting(File(it.path), it.takenAt) }
    return JobScreen(
        id = id,
        title = title,
        description = description,
        status = projection.status,
        priority = priority,
        windowStart = windowStart,
        windowEnd = windowEnd,
        customerName = customerName,
        customerPhone = customerPhone,
        customerAddress = customerAddress,
        siteAddress = siteAddress,
        siteLat = siteLat,
        siteLng = siteLng,
        allowed = projection.allowed,
        photos = (sent + waiting).sortedBy { it.takenAt },
        events = extras?.events.orEmpty(),
        report =
            extras?.report?.let {
                JobReport(
                    it.signerName,
                    it.notes,
                    it.completedAt,
                    it.pdfUrl?.let(links::resolve),
                    it.emailedAt,
                    it.emailError,
                )
            },
        notes = notes,
        pendingChanges = queued.size,
        notices = notices,
        detailLoaded = extras != null,
    )
}
