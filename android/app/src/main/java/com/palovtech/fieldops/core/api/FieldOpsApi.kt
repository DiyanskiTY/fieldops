package com.palovtech.fieldops.core.api

import java.io.File
import java.io.IOException
import java.time.Instant

/**
 * The API, as the app uses it: Retrofit in the app (RetrofitFieldOpsApi), a fake in the tests
 * of what sits on top. Every call either answers, throws [ApiException] for an answer that is an
 * error, or throws [IOException] when the API could not be reached.
 */
interface FieldOpsApi {
    suspend fun login(
        email: String,
        password: String,
    ): LoginResponse

    suspend fun jobs(query: JobQuery): List<JobSummaryDto>

    suspend fun job(id: Long): JobDetailDto

    suspend fun act(
        jobId: Long,
        request: ActionRequest,
    ): JobDetailDto

    suspend fun addPhoto(
        jobId: Long,
        upload: PhotoUpload,
    ): PhotoDto

    suspend fun complete(
        jobId: Long,
        completion: Completion,
    ): JobDetailDto

    suspend fun registerDevice(token: String)

    suspend fun unregisterDevice(token: String)

    /** Before sign-in: whether to offer the demo. */
    suspend fun clientConfig(): ClientConfigDto

    /** The demo technician (or dispatcher), where the API offers it. */
    suspend fun demoLogin(role: Role): LoginResponse

    suspend fun startShift()

    suspend fun stopShift()

    /** During a shift only: off shift the API answers 409. */
    suspend fun reportLocation(reading: LocationReading)
}

/** GET /jobs: windows ending after [from] and starting before [to], in any of [statuses] (all when empty). */
data class JobQuery(
    val from: Instant? = null,
    val to: Instant? = null,
    val statuses: Set<JobStatus> = emptySet(),
)

data class PhotoUpload(
    val clientId: String,
    val takenAt: Instant,
    val file: File,
)

data class Completion(
    val signerName: String,
    val notes: String?,
    val opId: String,
    val expectedUpdatedAt: String,
    val signaturePng: File,
)

/**
 * The API answered with an error ({"error": {code, message, details}}), or with something the app
 * cannot read ([BAD_RESPONSE]). [status] is the HTTP status, or 0 for a success the app cannot read.
 */
class ApiException(
    val status: Int,
    val code: String,
    message: String,
    val details: List<FieldIssue> = emptyList(),
    cause: Throwable? = null,
) : Exception(message, cause) {
    /**
     * Not the request's fault: the API was busy or failing (429, 5xx), or answered something the app
     * could not read. The same request may go again later (an opId makes that safe).
     */
    val isTemporary: Boolean get() = status == 0 || status == 429 || status in 500..599

    companion object {
        const val UNAUTHORIZED = "UNAUTHORIZED"
        const val INVALID_CREDENTIALS = "INVALID_CREDENTIALS"
        const val STALE_JOB = "STALE_JOB"
        const val INVALID_TRANSITION = "INVALID_TRANSITION"
        const val NOT_FOUND = "NOT_FOUND"
        const val TOO_MANY_REQUESTS = "TOO_MANY_REQUESTS"

        /** The answer was not the API's JSON (a proxy's error page, or a body the app cannot read). */
        const val BAD_RESPONSE = "BAD_RESPONSE"
    }
}
