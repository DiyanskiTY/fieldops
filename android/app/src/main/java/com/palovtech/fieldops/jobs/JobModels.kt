package com.palovtech.fieldops.jobs

import com.palovtech.fieldops.core.api.EventDto
import com.palovtech.fieldops.core.api.JobStatus
import com.palovtech.fieldops.core.api.Priority
import com.palovtech.fieldops.core.db.ChangeKind
import com.palovtech.fieldops.core.db.NoticeReason
import java.io.File
import java.time.Instant

/** What the technician does to a job. */
sealed interface JobChange {
    data object Start : JobChange

    data object Arrive : JobChange

    /**
     * A photo already saved at [file], handed over to the repository: it moves the file into its own
     * folder, or deletes it when the job does not take photos now.
     */
    data class AddPhoto(
        val file: File,
        val takenAt: Instant,
    ) : JobChange

    class Complete(
        val signerName: String,
        val notes: String?,
        val signaturePng: ByteArray,
    ) : JobChange
}

enum class SubmitResult {
    /** Saved on the phone, and on its way: the job shows it waiting until the API has it, or a notice says why not. */
    QUEUED,

    /** The job's status does not allow it (a second tap, say); nothing was saved. */
    NOT_ALLOWED,
}

/** What one sending of the outbox left (the worker's answer to WorkManager). */
enum class SendResult {
    /** Nothing is left to send. */
    ALL_SENT,

    /** No connection, or the API is busy or failing: the rest goes next time, with the same opIds. */
    RETRY_LATER,

    /** The API stopped taking the login token: the rest waits for the technician to sign in again. */
    SIGNED_OUT,
}

sealed interface RefreshResult {
    data object Done : RefreshResult

    data object Offline : RefreshResult

    /** The API stopped taking the login token; the session has already signed out. */
    data object SessionExpired : RefreshResult

    data class Failed(
        val message: String,
    ) : RefreshResult
}

sealed interface JobPhoto {
    val takenAt: Instant

    /** Stays the same while the photo is shown: its list key, and its key in the image cache. */
    val key: String

    data class Sent(
        val url: String,
        override val takenAt: Instant,
    ) : JobPhoto {
        /** The link without its expiry and signature, which change with every load. */
        override val key: String get() = url.substringBefore('?')
    }

    data class Waiting(
        val file: File,
        override val takenAt: Instant,
    ) : JobPhoto {
        override val key: String get() = file.path
    }
}

data class JobReport(
    val signerName: String,
    val notes: String?,
    val completedAt: Instant,
    val pdfUrl: String?,
    val emailedAt: Instant?,
    val emailError: String?,
)

/** A change of the technician's that the API refused, and the later changes to the job dropped with it. */
data class Notice(
    val id: Long,
    val jobId: Long,
    val jobTitle: String,
    val change: ChangeKind,
    val reason: NoticeReason,
    val message: String?,
    val alsoDropped: Int,
)

/** One job, as its screen shows it: the API's copy with the technician's unsent changes on top. */
data class JobScreen(
    val id: Long,
    val title: String,
    val description: String?,
    val status: JobStatus,
    val priority: Priority,
    val windowStart: Instant,
    val windowEnd: Instant,
    val customerName: String,
    val customerPhone: String?,
    val customerAddress: String,
    val siteAddress: String,
    val siteLat: Double,
    val siteLng: Double,
    val allowed: Set<TechnicianAction>,
    val photos: List<JobPhoto>,
    val events: List<EventDto>,
    val report: JobReport?,
    val notes: String,
    val pendingChanges: Int,
    val notices: List<Notice>,
    /** False until the job's history, photos and report have been loaded once. */
    val detailLoaded: Boolean,
) {
    /** On site: the job takes photos and work notes. */
    val onSite: Boolean get() = TechnicianFlow.worksOnSite(status)
}
