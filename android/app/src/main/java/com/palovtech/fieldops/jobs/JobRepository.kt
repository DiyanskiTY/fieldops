package com.palovtech.fieldops.jobs

import androidx.room.withTransaction
import com.palovtech.fieldops.core.api.ApiException
import com.palovtech.fieldops.core.api.ClientIds
import com.palovtech.fieldops.core.api.FieldOpsApi
import com.palovtech.fieldops.core.api.FileLinks
import com.palovtech.fieldops.core.api.JobQuery
import com.palovtech.fieldops.core.api.JobStatus
import com.palovtech.fieldops.core.db.FieldOpsDatabase
import com.palovtech.fieldops.core.db.NotesEntity
import com.palovtech.fieldops.core.db.OutboxEntity
import com.palovtech.fieldops.core.db.QueuedChange
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import java.time.Clock

/**
 * The technician's jobs (ADR 9). Room holds what the screens show: each job as the API last sent
 * it, with the technician's unsent changes on top. Every change goes into one ordered outbox and
 * is sent from there, with its opId, so the same path works online and offline and a resend is
 * applied once. A job with changes still queued is never replaced by a load, and an older copy
 * of a job never replaces a newer one.
 */
class JobRepository(
    private val db: FieldOpsDatabase,
    private val api: FieldOpsApi,
    private val clock: Clock,
    filesDir: File,
    private val links: FileLinks,
    private val sends: SendRequests,
) {
    private val dao = db.jobs()
    private val sender = OutboxSender(db, api, clock, ::loadJob)
    private val photosDir = File(filesDir, "photos")
    private val signaturesDir = File(filesDir, "signatures")

    /** One talk with the API at a time: sending the outbox and loading must not overtake each other. */
    private val lock = Mutex()

    // Each job comes with its queue, notes and notices from one transaction (StoredJob): never half a change.
    fun observeDay(): Flow<TechnicianDay> =
        dao.observeJobs().map { stored ->
            val cards = stored.map { it.job.toCard(it.queued, hasNotice = it.notices.isNotEmpty()) }
            planDay(cards, clock.instant(), clock.zone)
        }

    fun observeJob(id: Long): Flow<JobScreen?> =
        dao.observeJob(id).map { stored ->
            stored?.run { job.toScreen(queued, notes?.text.orEmpty(), notices.map { it.toNotice() }, links) }
        }

    fun observeNotices(): Flow<List<Notice>> = dao.observeNotices().map { notices -> notices.map { it.toNotice() } }

    /**
     * Sends what is queued, then loads the day (or one job, with its history, photos and report).
     * A change the API keeps failing (5xx) stays queued without holding back the load: the load
     * never replaces its job, and the result still says that something did not go.
     */
    suspend fun refresh(jobId: Long? = null): RefreshResult =
        lock.withLock {
            val report = sender.drain()
            when (report.stop) {
                OutboxSender.Stop.OFFLINE -> return@withLock RefreshResult.Offline
                OutboxSender.Stop.SESSION_EXPIRED -> return@withLock RefreshResult.SessionExpired
                OutboxSender.Stop.SERVER, null -> Unit
            }
            try {
                if (jobId == null) loadDay() else loadJob(jobId)
                if (report.stop == null) RefreshResult.Done else RefreshResult.Failed(report.message.orEmpty())
            } catch (_: IOException) {
                RefreshResult.Offline
            } catch (e: ApiException) {
                if (e.status == 401) RefreshResult.SessionExpired else RefreshResult.Failed(e.message.orEmpty())
            }
        }

    /**
     * Saves [change] on the phone and asks for it to be sent; returns at once, so a slow connection
     * never holds up the screen. The job shows it waiting until it is sent.
     */
    suspend fun submit(
        jobId: Long,
        change: JobChange,
    ): SubmitResult {
        if (enqueue(jobId, change) == null) {
            // The photo was handed over to be kept with the job; a job that takes none does not keep it.
            if (change is JobChange.AddPhoto) withContext(Dispatchers.IO) { change.file.delete() }
            return SubmitResult.NOT_ALLOWED
        }
        sends.request()
        return SubmitResult.QUEUED
    }

    /** Sends what is queued, oldest first (the background worker's work); loads and sending take turns. */
    suspend fun sendQueued(): SendResult =
        lock.withLock {
            when (sender.drain().stop) {
                null -> SendResult.ALL_SENT
                OutboxSender.Stop.OFFLINE, OutboxSender.Stop.SERVER -> SendResult.RETRY_LATER
                OutboxSender.Stop.SESSION_EXPIRED -> SendResult.SIGNED_OUT
            }
        }

    suspend fun saveNotes(
        jobId: Long,
        text: String,
    ) = dao.saveNotes(NotesEntity(jobId, text))

    suspend fun dismissNotice(id: Long) = dao.dismissNotice(id)

    /** Forgets every job, change, draft and file (sign-out, or another technician signing in). */
    suspend fun clear() =
        lock.withLock {
            withContext(Dispatchers.IO) {
                db.clearAllTables()
                // The deleted rows stay in the write-ahead log's old frames until overwritten: empty it.
                db.openHelper.writableDatabase
                    .query("PRAGMA wal_checkpoint(TRUNCATE)")
                    .use { it.moveToFirst() }
                photosDir.deleteRecursively()
                signaturesDir.deleteRecursively()
            }
            Unit
        }

    /**
     * Checks [change] against the job with its queued changes and queues it, in one transaction so
     * a second tap cannot queue the same step twice. Null when the job's status does not allow it.
     */
    private suspend fun enqueue(
        jobId: Long,
        change: JobChange,
    ): OutboxEntity? =
        db.withTransaction {
            val job = dao.job(jobId) ?: return@withTransaction null
            val projection = project(job, dao.queued(jobId))
            val opId = ClientIds.next()
            val queued: QueuedChange =
                when (change) {
                    JobChange.Start -> {
                        QueuedChange.Start.takeIf { TechnicianAction.START in projection.allowed }
                    }

                    JobChange.Arrive -> {
                        QueuedChange.Arrive.takeIf { TechnicianAction.ARRIVE in projection.allowed }
                    }

                    is JobChange.AddPhoto -> {
                        if (TechnicianFlow.worksOnSite(projection.status)) {
                            QueuedChange.Photo(moveInto(photosDir, "$opId.jpg", change.file).path, change.takenAt)
                        } else {
                            null
                        }
                    }

                    is JobChange.Complete -> {
                        if (TechnicianAction.COMPLETE in projection.allowed) {
                            val signature = File(signaturesDir.apply { mkdirs() }, "$opId.png")
                            signature.writeBytes(change.signaturePng)
                            QueuedChange.Complete(
                                change.signerName.trim(),
                                change.notes?.trim()?.ifEmpty { null },
                                signature.path,
                            )
                        } else {
                            null
                        }
                    }
                } ?: return@withTransaction null
            val entry = OutboxEntity(jobId = jobId, opId = opId, change = queued, queuedAt = clock.instant())
            dao.enqueue(entry)
            // The notes travel with the completion now.
            if (change is JobChange.Complete) dao.deleteNotes(listOf(jobId))
            entry
        }

    private fun moveInto(
        dir: File,
        name: String,
        file: File,
    ): File {
        val target = File(dir.apply { mkdirs() }, name)
        if (!file.renameTo(target)) {
            file.copyTo(target, overwrite = true)
            file.delete()
        }
        return target
    }

    private suspend fun loadDay() {
        val range = dayRange(clock.instant(), clock.zone)
        val loaded =
            coroutineScope {
                val window = async { api.jobs(JobQuery(from = range.todayStart, to = range.end)) }
                val outstanding = async { api.jobs(JobQuery(to = range.todayStart, statuses = OPEN_STATUSES)) }
                (window.await() + outstanding.await()).associateBy { it.id }
            }
        db.withTransaction {
            val busy = dao.jobsWithQueuedChanges().toSet()
            val stored = dao.jobs().associateBy { it.id }
            dao.upsert(
                loaded.values
                    .filter { it.id !in busy && !stored[it.id].isNewerThan(it.updatedAt) }
                    .map { it.toEntity(stored[it.id]?.extras) },
            )
            // Everything the two lists cover that they no longer have: done long ago, or no longer theirs.
            val gone =
                stored.values
                    .filter {
                        it.id !in loaded && it.id !in busy && it.windowStart < range.end
                    }.map { it.id }
            dao.deleteJobs(gone)
            dao.deleteNotes(gone)
        }
    }

    private suspend fun loadJob(id: Long) {
        val detail =
            try {
                api.job(id)
            } catch (e: ApiException) {
                if (e.status != 403 && e.status != 404) throw e
                // No longer the technician's: it goes, unless changes of theirs still wait to be refused.
                db.withTransaction {
                    if (id !in dao.jobsWithQueuedChanges()) {
                        dao.deleteJobs(listOf(id))
                        dao.deleteNotes(listOf(id))
                    }
                }
                return
            }
        db.withTransaction {
            if (id !in dao.jobsWithQueuedChanges() && !dao.job(id).isNewerThan(detail.updatedAt)) {
                dao.upsert(listOf(detail.toEntity()))
            }
        }
    }

    private companion object {
        val OPEN_STATUSES = JobStatus.entries.filter { it.isOpen }.toSet()
    }
}
