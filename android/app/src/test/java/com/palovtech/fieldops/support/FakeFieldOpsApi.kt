package com.palovtech.fieldops.support

import com.palovtech.fieldops.core.api.ActionRequest
import com.palovtech.fieldops.core.api.ApiException
import com.palovtech.fieldops.core.api.ClientConfigDto
import com.palovtech.fieldops.core.api.Completion
import com.palovtech.fieldops.core.api.FieldOpsApi
import com.palovtech.fieldops.core.api.JobDetailDto
import com.palovtech.fieldops.core.api.JobQuery
import com.palovtech.fieldops.core.api.JobStatus
import com.palovtech.fieldops.core.api.JobSummaryDto
import com.palovtech.fieldops.core.api.LocationReading
import com.palovtech.fieldops.core.api.LoginResponse
import com.palovtech.fieldops.core.api.PhotoDto
import com.palovtech.fieldops.core.api.PhotoUpload
import com.palovtech.fieldops.core.api.ReportDto
import com.palovtech.fieldops.core.api.Role
import com.palovtech.fieldops.core.api.StatusAction
import com.palovtech.fieldops.core.api.UserDto
import com.palovtech.fieldops.jobs.TechnicianAction
import java.io.IOException
import java.time.Instant

/**
 * An in-memory API that keeps the real one's rules for what the app does: the technician's
 * transitions, stale updatedAt, replayed opIds and photo clientIds. Tests make it unreachable
 * ([offline]), fail single calls ([failures]) or lose an answer after applying it ([loseNextAnswer]).
 */
class FakeFieldOpsApi : FieldOpsApi {
    val accounts = mutableMapOf<String, Pair<String, UserDto>>()
    val jobs = linkedMapOf<Long, JobDetailDto>()
    val devices = mutableSetOf<String>()
    val calls = mutableListOf<String>()
    val failures = ArrayDeque<Throwable>()

    /** One failure for the next call whose description starts with the key ("register", "act 7"). */
    val failOnce = mutableMapOf<String, Throwable>()

    /** Runs once, as the next call whose description starts with the key reaches the API. */
    val onCall = mutableMapOf<String, suspend () -> Unit>()
    var offline = false
    var loseNextAnswer = false
    var tokenLifetimeSeconds = 43_200L

    /** The token a call carries, as AuthInterceptor adds it: without one the API answers 401. */
    var token: () -> String? = { "token" }

    private val appliedOps = mutableSetOf<String>()
    private val photosByClientId = mutableMapOf<String, PhotoDto>()
    private var version = 0
    private var nextPhotoId = 100L

    fun addAccount(
        user: UserDto,
        password: String = "secret",
    ) {
        accounts[user.email] = password to user
    }

    private suspend fun gate(call: String) {
        calls += call
        onCall.keys.firstOrNull { call.startsWith(it) }?.let { key -> onCall.remove(key)?.invoke() }
        failures.removeFirstOrNull()?.let { throw it }
        failOnce.keys.firstOrNull { call.startsWith(it) }?.let { key -> failOnce.remove(key)?.let { throw it } }
        if (offline) throw IOException("offline")
        if (!call.startsWith("login") && token() == null) {
            throw ApiException(401, ApiException.UNAUTHORIZED, "Sign in first")
        }
    }

    private fun <T> answer(value: T): T {
        if (loseNextAnswer) {
            loseNextAnswer = false
            throw IOException("the answer was lost")
        }
        return value
    }

    private fun notFound(id: Long) = ApiException(404, ApiException.NOT_FOUND, "Job $id does not exist")

    private fun nextUpdatedAt(): String =
        Instant.parse("2026-12-04T10:00:00Z").plusSeconds((++version).toLong()).toString()

    /** A change the dispatcher makes on the server (the job's updatedAt moves on). */
    fun dispatcherChanges(
        id: Long,
        change: (JobDetailDto) -> JobDetailDto,
    ) {
        jobs[id] = change(jobs.getValue(id)).copy(updatedAt = nextUpdatedAt())
    }

    override suspend fun login(
        email: String,
        password: String,
    ): LoginResponse {
        gate("login $email")
        val (expected, user) =
            accounts[email]
                ?: throw ApiException(401, ApiException.INVALID_CREDENTIALS, "Wrong email or password")
        if (expected != password) throw ApiException(401, ApiException.INVALID_CREDENTIALS, "Wrong email or password")
        return answer(LoginResponse("token-${user.id}-${calls.size}", tokenLifetimeSeconds, user))
    }

    /** Lists answer from this copy when set: an answer read before later changes. */
    var listSnapshot: Map<Long, JobDetailDto>? = null

    /** Runs while a list is on its way, once. */
    var whileListing: (suspend () -> Unit)? = null

    override suspend fun jobs(query: JobQuery): List<JobSummaryDto> {
        gate("jobs")
        whileListing?.let {
            whileListing = null
            it()
        }
        return answer(
            (listSnapshot ?: jobs)
                .values
                .filter { query.from == null || it.windowEnd > query.from }
                .filter { query.to == null || it.windowStart < query.to }
                .filter { query.statuses.isEmpty() || it.status in query.statuses }
                .map { it.toSummary() },
        )
    }

    override suspend fun job(id: Long): JobDetailDto {
        gate("job $id")
        return answer(jobs[id] ?: throw notFound(id))
    }

    private fun applyStatusChange(
        id: Long,
        opId: String,
        expectedUpdatedAt: String,
        action: TechnicianAction,
        change: (JobDetailDto) -> JobDetailDto = { it },
    ): JobDetailDto {
        val job = jobs[id] ?: throw notFound(id)
        if (opId in appliedOps) return job
        if (job.updatedAt != expectedUpdatedAt) {
            throw ApiException(409, ApiException.STALE_JOB, "The job was changed")
        }
        if (job.status != action.from) {
            throw ApiException(409, ApiException.INVALID_TRANSITION, "Not from ${job.status}")
        }
        val changed = change(job.withStatus(action.to)).copy(updatedAt = nextUpdatedAt())
        jobs[id] = changed
        appliedOps += opId
        return changed
    }

    override suspend fun act(
        jobId: Long,
        request: ActionRequest,
    ): JobDetailDto {
        gate("act $jobId ${request.action}")
        val action =
            when (request.action) {
                StatusAction.START -> TechnicianAction.START
                StatusAction.ARRIVE -> TechnicianAction.ARRIVE
            }
        return answer(applyStatusChange(jobId, request.opId, request.expectedUpdatedAt, action))
    }

    override suspend fun addPhoto(
        jobId: Long,
        upload: PhotoUpload,
    ): PhotoDto {
        gate("photo $jobId ${upload.clientId}")
        photosByClientId[upload.clientId]?.let { return answer(it) }
        val job = jobs[jobId] ?: throw notFound(jobId)
        if (job.status != JobStatus.IN_PROGRESS) {
            throw ApiException(409, "CONFLICT", "Photos are added while the job is in progress")
        }
        check(upload.file.exists()) { "the photo file is gone: ${upload.file}" }
        val photo =
            PhotoDto(nextPhotoId++, "/api/files/photos/$jobId/${upload.clientId}.jpg?exp=1&sig=s", upload.takenAt)
        photosByClientId[upload.clientId] = photo
        jobs[jobId] = job.copy(photos = job.photos + photo)
        return answer(photo)
    }

    override suspend fun complete(
        jobId: Long,
        completion: Completion,
    ): JobDetailDto {
        gate("complete $jobId")
        check(completion.signaturePng.exists()) { "the signature file is gone" }
        val done =
            applyStatusChange(jobId, completion.opId, completion.expectedUpdatedAt, TechnicianAction.COMPLETE) {
                it.copy(
                    report =
                        ReportDto(
                            signerName = completion.signerName,
                            notes = completion.notes,
                            completedAt = Instant.parse("2026-12-04T10:30:00Z"),
                            signatureUrl = "/api/files/signatures/$jobId/s.png?exp=1&sig=s",
                            pdfUrl = null,
                            emailedAt = null,
                            emailError = null,
                        ),
                )
            }
        return answer(done)
    }

    override suspend fun registerDevice(token: String) {
        gate("register $token")
        devices += token
        answer(Unit)
    }

    override suspend fun unregisterDevice(token: String) {
        gate("unregister $token")
        devices -= token
        answer(Unit)
    }

    /** What GET /client-config answers. */
    var clientConfig = ClientConfigDto(demoMode = false, demoLogin = false)

    /** The account POST /auth/demo signs in as, by role. */
    val demoAccounts = mutableMapOf<Role, UserDto>()

    /** The technician's shift as the API keeps it (in memory: an API restart ends it), and the positions it took. */
    var onShift = false
    val positions = mutableListOf<LocationReading>()

    override suspend fun clientConfig(): ClientConfigDto {
        gate("client-config")
        return answer(clientConfig)
    }

    override suspend fun demoLogin(role: Role): LoginResponse {
        gate("demo $role")
        val user = demoAccounts[role] ?: throw ApiException(404, ApiException.NOT_FOUND, "No demo sign-in")
        return answer(LoginResponse("token-${user.id}-${calls.size}", tokenLifetimeSeconds, user))
    }

    override suspend fun startShift() {
        gate("shift start")
        onShift = true
        answer(Unit)
    }

    override suspend fun stopShift() {
        gate("shift stop")
        onShift = false
        answer(Unit)
    }

    override suspend fun reportLocation(reading: LocationReading) {
        gate("location")
        if (!onShift) throw ApiException(409, "CONFLICT", "Start your shift before sharing your location")
        positions += reading
        answer(Unit)
    }
}
