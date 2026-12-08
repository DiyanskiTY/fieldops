@file:UseSerializers(InstantSerializer::class)

package com.palovtech.fieldops.core.db

import androidx.room.Dao
import androidx.room.Database
import androidx.room.Embedded
import androidx.room.Entity
import androidx.room.Index
import androidx.room.Insert
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Relation
import androidx.room.RoomDatabase
import androidx.room.Transaction
import androidx.room.TypeConverter
import androidx.room.TypeConverters
import androidx.room.Upsert
import com.palovtech.fieldops.core.api.ApiJson
import com.palovtech.fieldops.core.api.EventDto
import com.palovtech.fieldops.core.api.InstantSerializer
import com.palovtech.fieldops.core.api.JobAction
import com.palovtech.fieldops.core.api.JobActionSerializer
import com.palovtech.fieldops.core.api.JobStatus
import com.palovtech.fieldops.core.api.PhotoDto
import com.palovtech.fieldops.core.api.Priority
import com.palovtech.fieldops.core.api.ReportDto
import kotlinx.coroutines.flow.Flow
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.UseSerializers
import kotlinx.serialization.builtins.ListSerializer
import java.time.Instant

/*
 * The app's storage (ADR 9). jobs holds each job as the API last sent it; outbox the changes the
 * technician made that the API does not have yet, in the order they were made; notes the draft of
 * each job's work notes; notices the changes the API refused, until the technician has read them.
 */

/** The parts only GET /jobs/{id} has, as the API sent them. */
@Serializable
data class JobExtras(
    val events: List<EventDto>,
    val photos: List<PhotoDto>,
    val report: ReportDto?,
)

@Entity(tableName = "jobs")
data class JobEntity(
    @PrimaryKey val id: Long,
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
    /** As the API wrote it: sent back as expectedUpdatedAt. */
    val updatedAt: String,
    val allowedActions: List<JobAction>,
    /** Null until the job's detail has been loaded. */
    val extras: JobExtras?,
)

/** A change waiting for the API, as stored in the outbox. */
@Serializable
sealed interface QueuedChange {
    @Serializable
    @SerialName("start")
    data object Start : QueuedChange

    @Serializable
    @SerialName("arrive")
    data object Arrive : QueuedChange

    @Serializable
    @SerialName("photo")
    data class Photo(
        val path: String,
        val takenAt: Instant,
    ) : QueuedChange

    @Serializable
    @SerialName("complete")
    data class Complete(
        val signerName: String,
        val notes: String?,
        val signaturePath: String,
    ) : QueuedChange
}

@Entity(tableName = "outbox", indices = [Index("jobId")])
data class OutboxEntity(
    @PrimaryKey(autoGenerate = true) val seq: Long = 0,
    val jobId: Long,
    /** The opId of a status change, or the clientId of a photo: a resend is applied once. */
    val opId: String,
    val change: QueuedChange,
    val queuedAt: Instant,
)

@Entity(tableName = "notes")
data class NotesEntity(
    @PrimaryKey val jobId: Long,
    val text: String,
)

/**
 * A job with what the phone keeps beside it, read in one transaction: a change written in one
 * (a sent photo joins the job and leaves the queue) is seen whole or not at all.
 */
data class StoredJob(
    @Embedded val job: JobEntity,
    @Relation(parentColumn = "id", entityColumn = "jobId") private val outbox: List<OutboxEntity>,
    @Relation(parentColumn = "id", entityColumn = "jobId") val notes: NotesEntity?,
    @Relation(parentColumn = "id", entityColumn = "jobId") private val noticeRows: List<NoticeEntity>,
) {
    /** The job's queued changes, oldest first. */
    val queued: List<OutboxEntity> get() = outbox.sortedBy { it.seq }

    val notices: List<NoticeEntity> get() = noticeRows.sortedBy { it.id }
}

enum class ChangeKind { START, ARRIVE, PHOTO, COMPLETE }

enum class NoticeReason {
    /** The job changed on the server first (409): the dispatcher edited, reassigned or cancelled it. */
    CHANGED,

    /** The job is no longer the technician's (403, 404). */
    NOT_YOURS,

    /** The API refused the change for another reason, given in the notice's message. */
    REFUSED,

    /** The photo or signature the change carried was no longer on the phone. */
    LOST,
}

@Entity(tableName = "notices", indices = [Index("jobId")])
data class NoticeEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val jobId: Long,
    val jobTitle: String,
    val change: ChangeKind,
    val reason: NoticeReason,
    val message: String?,
    /** Later changes to the same job that were dropped with it. */
    val alsoDropped: Int,
    val createdAt: Instant,
)

private val ACTIONS = ListSerializer(JobActionSerializer)

class Converters {
    @TypeConverter fun instantToMillis(value: Instant): Long = value.toEpochMilli()

    @TypeConverter fun millisToInstant(value: Long): Instant = Instant.ofEpochMilli(value)

    @TypeConverter
    fun actionsToText(value: List<JobAction>): String = ApiJson.encodeToString(ACTIONS, value)

    @TypeConverter
    fun textToActions(value: String): List<JobAction> = ApiJson.decodeFromString(ACTIONS, value)

    @TypeConverter
    fun extrasToText(value: JobExtras?): String? = value?.let { ApiJson.encodeToString(JobExtras.serializer(), it) }

    /** A copy written by another version of the app that no longer reads is not kept: the job's detail loads it again. */
    @TypeConverter
    fun textToExtras(value: String?): JobExtras? =
        value?.let {
            try {
                ApiJson.decodeFromString(JobExtras.serializer(), it)
            } catch (_: SerializationException) {
                null
            }
        }

    @TypeConverter
    fun changeToText(value: QueuedChange): String = ApiJson.encodeToString(QueuedChange.serializer(), value)

    @TypeConverter
    fun textToChange(value: String): QueuedChange = ApiJson.decodeFromString(QueuedChange.serializer(), value)
}

@Dao
interface JobDao {
    @Transaction
    @Query("SELECT * FROM jobs")
    fun observeJobs(): Flow<List<StoredJob>>

    @Transaction
    @Query("SELECT * FROM jobs WHERE id = :id")
    fun observeJob(id: Long): Flow<StoredJob?>

    @Query("SELECT * FROM jobs WHERE id = :id")
    suspend fun job(id: Long): JobEntity?

    @Query("SELECT * FROM jobs")
    suspend fun jobs(): List<JobEntity>

    @Upsert
    suspend fun upsert(jobs: List<JobEntity>)

    @Query("DELETE FROM jobs WHERE id IN (:ids)")
    suspend fun deleteJobs(ids: Collection<Long>)

    @Query("SELECT * FROM outbox ORDER BY seq LIMIT 1")
    suspend fun firstQueued(): OutboxEntity?

    @Query("SELECT * FROM outbox WHERE jobId = :jobId ORDER BY seq")
    suspend fun queued(jobId: Long): List<OutboxEntity>

    @Query("SELECT DISTINCT jobId FROM outbox")
    suspend fun jobsWithQueuedChanges(): List<Long>

    @Insert
    suspend fun enqueue(change: OutboxEntity): Long

    @Query("DELETE FROM outbox WHERE seq IN (:seqs)")
    suspend fun dequeue(seqs: Collection<Long>)

    @Upsert
    suspend fun saveNotes(notes: NotesEntity)

    @Query("DELETE FROM notes WHERE jobId IN (:jobIds)")
    suspend fun deleteNotes(jobIds: Collection<Long>)

    @Query("SELECT * FROM notices ORDER BY id")
    fun observeNotices(): Flow<List<NoticeEntity>>

    @Insert
    suspend fun addNotice(notice: NoticeEntity)

    @Query("DELETE FROM notices WHERE id = :id")
    suspend fun dismissNotice(id: Long)
}

@Database(
    entities = [JobEntity::class, OutboxEntity::class, NotesEntity::class, NoticeEntity::class],
    version = 1,
)
@TypeConverters(Converters::class)
abstract class FieldOpsDatabase : RoomDatabase() {
    abstract fun jobs(): JobDao
}
