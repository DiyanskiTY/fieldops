package com.palovtech.fieldops.core.api

import kotlinx.serialization.SerializationException
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.asRequestBody
import retrofit2.HttpException
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Path
import retrofit2.http.Query

/** The production adapter of [FieldOpsApi]: Retrofit over OkHttp, errors read into [ApiException]. */
class RetrofitFieldOpsApi(
    apiUrl: String,
    client: OkHttpClient,
) : FieldOpsApi {
    private val service: Service =
        Retrofit
            .Builder()
            .baseUrl(apiUrl)
            .client(client)
            .addConverterFactory(ApiJson.asConverterFactory("application/json".toMediaType()))
            .build()
            .create(Service::class.java)

    override suspend fun login(
        email: String,
        password: String,
    ): LoginResponse = call { service.login(LoginRequest(email, password)) }

    override suspend fun jobs(query: JobQuery): List<JobSummaryDto> =
        call {
            service
                .jobs(
                    from = query.from?.toString(),
                    to = query.to?.toString(),
                    status = query.statuses.takeIf { it.isNotEmpty() }?.joinToString(",") { it.wireName },
                ).data
        }

    override suspend fun job(id: Long): JobDetailDto = call { service.job(id) }

    override suspend fun act(
        jobId: Long,
        request: ActionRequest,
    ): JobDetailDto = call { service.act(jobId, request) }

    override suspend fun addPhoto(
        jobId: Long,
        upload: PhotoUpload,
    ): PhotoDto {
        val form =
            MultipartBody
                .Builder()
                .setType(MultipartBody.FORM)
                .addFormDataPart(PhotoForm.CLIENT_ID, upload.clientId)
                .addFormDataPart(PhotoForm.TAKEN_AT, upload.takenAt.toString())
                .addFormDataPart(PhotoForm.PHOTO, upload.file.name, upload.file.asRequestBody(JPEG))
                .build()
        return call { service.addPhoto(jobId, form) }
    }

    override suspend fun complete(
        jobId: Long,
        completion: Completion,
    ): JobDetailDto {
        val form =
            MultipartBody
                .Builder()
                .setType(MultipartBody.FORM)
                .addFormDataPart(CompleteForm.SIGNER_NAME, completion.signerName)
                .apply { completion.notes?.let { addFormDataPart(CompleteForm.NOTES, it) } }
                .addFormDataPart(CompleteForm.OP_ID, completion.opId)
                .addFormDataPart(CompleteForm.EXPECTED_UPDATED_AT, completion.expectedUpdatedAt)
                .addFormDataPart(
                    CompleteForm.SIGNATURE,
                    completion.signaturePng.name,
                    completion.signaturePng.asRequestBody(PNG),
                ).build()
        return call { service.complete(jobId, form) }
    }

    override suspend fun registerDevice(token: String) = call { service.registerDevice(token) }

    override suspend fun unregisterDevice(token: String) = call { service.unregisterDevice(token) }

    override suspend fun clientConfig(): ClientConfigDto = call { service.clientConfig() }

    override suspend fun demoLogin(role: Role): LoginResponse = call { service.demoLogin(DemoLoginRequest(role)) }

    override suspend fun startShift() = call { service.startShift() }

    override suspend fun stopShift() = call { service.stopShift() }

    override suspend fun reportLocation(reading: LocationReading) = call { service.reportLocation(reading) }

    /** Runs a call, turning an error answer, or an answer the app cannot read, into [ApiException]. */
    private suspend fun <T> call(block: suspend () -> T): T =
        try {
            block()
        } catch (e: HttpException) {
            throw e.toApiException()
        } catch (e: SerializationException) {
            throw ApiException(0, ApiException.BAD_RESPONSE, "The API's answer could not be read", cause = e)
        }

    private fun HttpException.toApiException(): ApiException {
        val status = code()
        val body = response()?.errorBody()?.string().orEmpty()
        return try {
            val error = ApiJson.decodeFromString(ErrorDto.serializer(), body).error
            ApiException(status, error.code, error.message, error.details)
        } catch (e: SerializationException) {
            ApiException(status, ApiException.BAD_RESPONSE, "The API answered HTTP $status", cause = e)
        }
    }

    private interface Service {
        @POST("auth/login")
        suspend fun login(
            @Body body: LoginRequest,
        ): LoginResponse

        @GET("jobs")
        suspend fun jobs(
            @Query("from") from: String?,
            @Query("to") to: String?,
            @Query("status") status: String?,
        ): JobListDto

        @GET("jobs/{id}")
        suspend fun job(
            @Path("id") id: Long,
        ): JobDetailDto

        @POST("jobs/{id}/actions")
        suspend fun act(
            @Path("id") id: Long,
            @Body body: ActionRequest,
        ): JobDetailDto

        @POST("jobs/{id}/photos")
        suspend fun addPhoto(
            @Path("id") id: Long,
            @Body form: RequestBody,
        ): PhotoDto

        @POST("jobs/{id}/complete")
        suspend fun complete(
            @Path("id") id: Long,
            @Body form: RequestBody,
        ): JobDetailDto

        @PUT("me/devices/{token}")
        suspend fun registerDevice(
            @Path("token") token: String,
        )

        @DELETE("me/devices/{token}")
        suspend fun unregisterDevice(
            @Path("token") token: String,
        )

        @GET("client-config")
        suspend fun clientConfig(): ClientConfigDto

        @POST("auth/demo")
        suspend fun demoLogin(
            @Body body: DemoLoginRequest,
        ): LoginResponse

        @POST("me/shift/start")
        suspend fun startShift()

        @POST("me/shift/stop")
        suspend fun stopShift()

        @PUT("me/location")
        suspend fun reportLocation(
            @Body body: LocationReading,
        )
    }

    private companion object {
        val JPEG = "image/jpeg".toMediaType()
        val PNG = "image/png".toMediaType()
    }
}
