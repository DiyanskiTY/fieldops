@file:UseSerializers(
    InstantSerializer::class,
    JobStatusSerializer::class,
    PrioritySerializer::class,
    JobActionSerializer::class,
    EventKindSerializer::class,
)

package com.palovtech.fieldops.core.api

import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.UseSerializers
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.Json
import java.time.Instant

/*
 * The API's JSON, as api/openapi.json describes it. Only what the app uses is declared; unknown
 * fields are ignored, so an app already installed keeps working when the API adds one.
 * ApiContractTest checks every name, type and nullability here against openapi.json.
 */

val ApiJson =
    Json {
        ignoreUnknownKeys = true
    }

/**
 * Reads an enum by its @SerialName as the generated serializer does, except that a name this app
 * does not know (an API newer than an APK already installed) reads as [unknown] instead of
 * failing the whole answer. The descriptor is the generated one: ApiContractTest still sees the
 * names the app knows.
 */
open class TolerantEnumSerializer<T : Enum<T>>(
    private val known: KSerializer<T>,
    private val values: List<T>,
    private val unknown: T,
) : KSerializer<T> {
    override val descriptor: SerialDescriptor = known.descriptor

    override fun serialize(
        encoder: Encoder,
        value: T,
    ) = known.serialize(encoder, value)

    override fun deserialize(decoder: Decoder): T =
        values.getOrNull(descriptor.getElementIndex(decoder.decodeString())) ?: unknown
}

object JobStatusSerializer : TolerantEnumSerializer<JobStatus>(
    JobStatus.serializer(),
    JobStatus.entries,
    JobStatus.UNKNOWN,
)

object PrioritySerializer : TolerantEnumSerializer<Priority>(Priority.serializer(), Priority.entries, Priority.UNKNOWN)

object JobActionSerializer : TolerantEnumSerializer<JobAction>(
    JobAction.serializer(),
    JobAction.entries,
    JobAction.UNKNOWN,
)

object EventKindSerializer : TolerantEnumSerializer<EventKind>(
    EventKind.serializer(),
    EventKind.entries,
    EventKind.UNKNOWN,
)

@Serializable
enum class JobStatus {
    @SerialName("new")
    NEW,

    @SerialName("assigned")
    ASSIGNED,

    @SerialName("en_route")
    EN_ROUTE,

    @SerialName("in_progress")
    IN_PROGRESS,

    @SerialName("done")
    DONE,

    @SerialName("cancelled")
    CANCELLED,

    /** A status of an API newer than this app (the app offers no action on it). */
    UNKNOWN,
    ;

    /** Still to be worked: not done, not cancelled, and a status the app knows. */
    val isOpen: Boolean get() = this != DONE && this != CANCELLED && this != UNKNOWN

    /** The name the API uses ("en_route"), as in the query string of GET /jobs. */
    val wireName: String get() = serializer().descriptor.getElementName(ordinal)
}

@Serializable
enum class Priority {
    @SerialName("low")
    LOW,

    @SerialName("normal")
    NORMAL,

    @SerialName("high")
    HIGH,

    @SerialName("urgent")
    URGENT,

    /** A priority of an API newer than this app. */
    UNKNOWN,
}

/** Every action the API may list in allowedActions (a technician only ever gets start, arrive, complete). */
@Serializable
enum class JobAction {
    @SerialName("assign")
    ASSIGN,

    @SerialName("unassign")
    UNASSIGN,

    @SerialName("start")
    START,

    @SerialName("arrive")
    ARRIVE,

    @SerialName("complete")
    COMPLETE,

    @SerialName("cancel")
    CANCEL,

    @SerialName("edit")
    EDIT,

    /** An action of an API newer than this app: never offered (JobMapping leaves it out). */
    UNKNOWN,
}

@Serializable
enum class Role {
    @SerialName("dispatcher")
    DISPATCHER,

    @SerialName("technician")
    TECHNICIAN,
}

@Serializable
enum class EventKind {
    @SerialName("create")
    CREATE,

    @SerialName("assign")
    ASSIGN,

    @SerialName("unassign")
    UNASSIGN,

    @SerialName("start")
    START,

    @SerialName("arrive")
    ARRIVE,

    @SerialName("complete")
    COMPLETE,

    @SerialName("cancel")
    CANCEL,

    /** A kind of history entry of an API newer than this app. */
    UNKNOWN,
}

/** The status changes the app sends to POST /jobs/{id}/actions (complete has its own endpoint). */
@Serializable
enum class StatusAction {
    @SerialName("start")
    START,

    @SerialName("arrive")
    ARRIVE,
}

@Serializable
data class UserDto(
    val id: Long,
    val name: String,
    val email: String,
    val role: Role,
)

@Serializable
data class LoginRequest(
    val email: String,
    val password: String,
)

/** POST /auth/demo: the demo account to sign in as, without a password. */
@Serializable
data class DemoLoginRequest(
    val role: Role,
)

/** GET /client-config: what the deployment offers before anyone signs in. */
@Serializable
data class ClientConfigDto(
    val demoMode: Boolean,
    val demoLogin: Boolean,
)

/** PUT /me/location: where the phone is, during the technician's shift. */
@Serializable
data class LocationReading(
    val lat: Double,
    val lng: Double,
    /** Accuracy radius in metres, as the phone reports it. */
    val accuracy: Double?,
)

@Serializable
data class LoginResponse(
    val accessToken: String,
    val expiresIn: Long,
    val user: UserDto,
)

@Serializable
data class PersonRef(
    val id: Long,
    val name: String,
)

@Serializable
data class CustomerRef(
    val id: Long,
    val name: String,
    val phone: String?,
    val address: String,
)

/** Where the work is: the customer's address, or one the job has of its own. */
@Serializable
data class SiteDto(
    val address: String,
    val lat: Double,
    val lng: Double,
)

@Serializable
data class JobSummaryDto(
    val id: Long,
    val title: String,
    val description: String?,
    val status: JobStatus,
    val priority: Priority,
    val windowStart: Instant,
    val windowEnd: Instant,
    val customer: CustomerRef,
    val site: SiteDto,
    val technician: PersonRef?,
    /** Kept exactly as the API wrote it: it goes back as expectedUpdatedAt. */
    val updatedAt: String,
    val allowedActions: List<JobAction>,
)

@Serializable
data class JobListDto(
    val data: List<JobSummaryDto>,
)

@Serializable
data class EventDto(
    val id: Long,
    val kind: EventKind,
    val fromStatus: JobStatus?,
    val toStatus: JobStatus,
    val user: PersonRef,
    val note: String?,
    val createdAt: Instant,
)

@Serializable
data class PhotoDto(
    val id: Long,
    /** A signed link, relative to the API's origin (/api/files/...), that works until it expires. */
    val url: String,
    val takenAt: Instant,
)

@Serializable
data class ReportDto(
    val signerName: String,
    val notes: String?,
    val completedAt: Instant,
    val signatureUrl: String,
    val pdfUrl: String?,
    val emailedAt: Instant?,
    val emailError: String?,
)

@Serializable
data class JobDetailDto(
    val id: Long,
    val title: String,
    val description: String?,
    val status: JobStatus,
    val priority: Priority,
    val windowStart: Instant,
    val windowEnd: Instant,
    val customer: CustomerRef,
    val site: SiteDto,
    val technician: PersonRef?,
    val updatedAt: String,
    val allowedActions: List<JobAction>,
    val events: List<EventDto>,
    val photos: List<PhotoDto>,
    val report: ReportDto?,
) {
    fun toSummary(): JobSummaryDto =
        JobSummaryDto(
            id = id,
            title = title,
            description = description,
            status = status,
            priority = priority,
            windowStart = windowStart,
            windowEnd = windowEnd,
            customer = customer,
            site = site,
            technician = technician,
            updatedAt = updatedAt,
            allowedActions = allowedActions,
        )
}

@Serializable
data class ActionRequest(
    val action: StatusAction,
    val opId: String,
    val expectedUpdatedAt: String,
)

@Serializable
data class ErrorDto(
    val error: ErrorBody,
)

@Serializable
data class ErrorBody(
    /** One of the API's error codes; a string, so a code added later still reads. */
    val code: String,
    val message: String,
    val details: List<FieldIssue> = emptyList(),
)

@Serializable
data class FieldIssue(
    val field: String,
    val message: String,
)

object InstantSerializer : KSerializer<Instant> {
    override val descriptor = PrimitiveSerialDescriptor("java.time.Instant", PrimitiveKind.STRING)

    override fun serialize(
        encoder: Encoder,
        value: Instant,
    ) = encoder.encodeString(value.toString())

    override fun deserialize(decoder: Decoder): Instant = Instant.parse(decoder.decodeString())
}
