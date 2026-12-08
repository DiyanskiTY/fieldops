package com.palovtech.fieldops.jobs

import androidx.room.withTransaction
import com.palovtech.fieldops.core.api.ActionRequest
import com.palovtech.fieldops.core.api.ApiException
import com.palovtech.fieldops.core.api.Completion
import com.palovtech.fieldops.core.api.FieldOpsApi
import com.palovtech.fieldops.core.api.PhotoDto
import com.palovtech.fieldops.core.api.PhotoUpload
import com.palovtech.fieldops.core.api.StatusAction
import com.palovtech.fieldops.core.db.FieldOpsDatabase
import com.palovtech.fieldops.core.db.JobEntity
import com.palovtech.fieldops.core.db.NoticeEntity
import com.palovtech.fieldops.core.db.NoticeReason
import com.palovtech.fieldops.core.db.OutboxEntity
import com.palovtech.fieldops.core.db.QueuedChange
import java.io.File
import java.io.IOException
import java.time.Clock

/**
 * Sends the outbox to the API, oldest change first, so a job's changes arrive in the order they
 * were made (its photos before its completion). Part of JobRepository, which calls it with its
 * lock held; the background worker goes through JobRepository too, never here.
 */
internal class OutboxSender(
    private val db: FieldOpsDatabase,
    private val api: FieldOpsApi,
    private val clock: Clock,
    /** JobRepository's own load of one job, with its rules (a busy job or a newer copy is left alone). */
    private val loadJob: suspend (Long) -> Unit,
) {
    private val dao = db.jobs()

    /** Why a drain stopped with changes still queued: they stay, and go at the next one. */
    enum class Stop { OFFLINE, SESSION_EXPIRED, SERVER }

    data class Report(
        /** opIds the API applied. */
        val sent: Set<String>,
        /** opIds the API refused, or dropped with one it refused. */
        val rejected: Set<String>,
        val stop: Stop?,
        val message: String? = null,
    )

    suspend fun drain(): Report {
        val sent = mutableSetOf<String>()
        val rejected = mutableSetOf<String>()
        while (true) {
            val entry = dao.firstQueued() ?: return Report(sent, rejected, null)
            val job = dao.job(entry.jobId)
            if (job == null) {
                // Cannot happen (a job with queued changes is never deleted), but must not stop the queue.
                rejected += drop(entry, null, NoticeReason.NOT_YOURS, null)
                continue
            }
            if (entry.change.file?.exists() == false) {
                // Never sendable: going on would read as "offline" at every try and hold up the queue.
                rejected += drop(entry, job, NoticeReason.LOST, null)
                continue
            }
            try {
                send(entry, job)
                sent += entry.opId
            } catch (_: IOException) {
                return Report(sent, rejected, Stop.OFFLINE)
            } catch (e: ApiException) {
                when {
                    e.status == 401 -> return Report(sent, rejected, Stop.SESSION_EXPIRED)
                    e.isTemporary -> return Report(sent, rejected, Stop.SERVER, e.message)
                    else -> rejected += drop(entry, job, reasonFor(e.status), e.message)
                }
            }
        }
    }

    private suspend fun send(
        entry: OutboxEntity,
        job: JobEntity,
    ) {
        suspend fun act(action: StatusAction) =
            applied(entry, api.act(job.id, ActionRequest(action, entry.opId, job.updatedAt)).toEntity())

        when (val change = entry.change) {
            QueuedChange.Start -> {
                act(StatusAction.START)
            }

            QueuedChange.Arrive -> {
                act(StatusAction.ARRIVE)
            }

            is QueuedChange.Photo -> {
                val photo = api.addPhoto(job.id, PhotoUpload(entry.opId, change.takenAt, File(change.path)))
                photoAdded(entry, photo)
            }

            is QueuedChange.Complete -> {
                val completion =
                    Completion(change.signerName, change.notes, entry.opId, job.updatedAt, File(change.signaturePath))
                applied(entry, api.complete(job.id, completion).toEntity())
            }
        }
    }

    /** The API's answer becomes the job's copy (its updatedAt goes with the job's next change). */
    private suspend fun applied(
        entry: OutboxEntity,
        answer: JobEntity,
    ) {
        db.withTransaction {
            dao.upsert(listOf(answer))
            dao.dequeue(listOf(entry.seq))
        }
        entry.change.file?.delete()
    }

    /** A photo does not change the job; it joins the job's photos if they are loaded. */
    private suspend fun photoAdded(
        entry: OutboxEntity,
        photo: PhotoDto,
    ) {
        db.withTransaction {
            val job = dao.job(entry.jobId)
            val extras = job?.extras
            if (job != null && extras != null) {
                val photos = extras.photos.filter { it.id != photo.id } + photo
                dao.upsert(listOf(job.copy(extras = extras.copy(photos = photos))))
            }
            dao.dequeue(listOf(entry.seq))
        }
        entry.change.file?.delete()
    }

    /**
     * The API refused [entry]: it is dropped with the job's later changes (they followed from it),
     * the technician gets a notice, and the job is loaded again as the API has it now.
     */
    private suspend fun drop(
        entry: OutboxEntity,
        job: JobEntity?,
        reason: NoticeReason,
        message: String?,
    ): List<String> {
        val dropped =
            db.withTransaction {
                // Read in the transaction: a change queued meanwhile followed from this one and goes with it.
                val dropped = dao.queued(entry.jobId)
                dao.dequeue(dropped.map { it.seq })
                dao.addNotice(
                    NoticeEntity(
                        jobId = entry.jobId,
                        jobTitle = job?.title.orEmpty(),
                        change = entry.change.kind,
                        reason = reason,
                        message = message,
                        alsoDropped = dropped.size - 1,
                        createdAt = clock.instant(),
                    ),
                )
                dropped
            }
        dropped.forEach { it.change.file?.delete() }
        reload(entry.jobId)
        return dropped.map { it.opId }
    }

    /** The job as the API has it now (gone when no longer theirs); otherwise the next refresh loads it. */
    private suspend fun reload(jobId: Long) {
        try {
            loadJob(jobId)
        } catch (_: ApiException) {
            // Not loaded: the job keeps its last copy until the next refresh.
        } catch (_: IOException) {
            // Likewise.
        }
    }

    private fun reasonFor(status: Int): NoticeReason =
        when (status) {
            409 -> NoticeReason.CHANGED
            403, 404 -> NoticeReason.NOT_YOURS
            else -> NoticeReason.REFUSED
        }
}
