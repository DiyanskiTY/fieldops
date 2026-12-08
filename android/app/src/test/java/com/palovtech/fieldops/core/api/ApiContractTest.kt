package com.palovtech.fieldops.core.api

import com.palovtech.fieldops.support.ApiSnapshots
import com.palovtech.fieldops.support.Direction
import com.palovtech.fieldops.support.OpenApiContract
import com.palovtech.fieldops.support.at
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The app's DTOs, form parts, limits and ids against the API's committed api/openapi.json. */
class ApiContractTest {
    private val contract = OpenApiContract(ApiSnapshots.openApi)

    private fun assertFits(
        descriptor: SerialDescriptor,
        schema: JsonObject,
        direction: Direction,
    ) {
        val differences = contract.differences(descriptor, schema, direction)
        assertTrue(differences.joinToString("\n", prefix = "\n"), differences.isEmpty())
    }

    private fun requestBody(
        path: String,
        contentType: String,
    ): JsonObject =
        ApiSnapshots.openApi.at("paths", path, "post", "requestBody", "content", contentType, "schema").jsonObject

    @Serializable
    private data class WrongJob(
        val id: String,
        val titel: String,
        val status: JobStatus?,
    )

    @Serializable
    private enum class NarrowStatus {
        @SerialName("new")
        NEW,
    }

    @Serializable
    private data class NarrowJob(
        val status: NarrowStatus,
    )

    @Test
    fun `the check finds a wrong type, an unknown field, nullability and a missing enum value`() {
        val job = contract.schema("JobSummary")
        assertEquals(
            listOf(
                "WrongJob.id: string in the app, integer in the API",
                "WrongJob.titel: not in the API",
                "WrongJob.status: the app has nullable=true, the API nullable=false",
            ),
            contract.differences(WrongJob.serializer().descriptor, job, Direction.RESPONSE).map {
                it.substringAfterLast("ApiContractTest.")
            },
        )
        val narrow = contract.differences(NarrowJob.serializer().descriptor, job, Direction.RESPONSE)
        assertEquals(5, narrow.count { "the app cannot read" in it })
    }

    @Test
    fun `the answers the app reads match the API`() {
        val answers =
            mapOf(
                "LoginResponse" to LoginResponse.serializer().descriptor,
                "User" to UserDto.serializer().descriptor,
                "JobList" to JobListDto.serializer().descriptor,
                "JobSummary" to JobSummaryDto.serializer().descriptor,
                "JobDetail" to JobDetailDto.serializer().descriptor,
                "JobPhoto" to PhotoDto.serializer().descriptor,
                "JobEvent" to EventDto.serializer().descriptor,
                "JobReport" to ReportDto.serializer().descriptor,
                "Error" to ErrorDto.serializer().descriptor,
                "ClientConfig" to ClientConfigDto.serializer().descriptor,
            )
        answers.forEach { (schema, descriptor) -> assertFits(descriptor, contract.schema(schema), Direction.RESPONSE) }
    }

    @Test
    fun `the requests the app sends fit the API`() {
        assertFits(LoginRequest.serializer().descriptor, contract.schema("LoginRequest"), Direction.REQUEST)
        assertFits(DemoLoginRequest.serializer().descriptor, contract.schema("DemoLoginRequest"), Direction.REQUEST)
        assertFits(LocationReading.serializer().descriptor, contract.schema("LocationReading"), Direction.REQUEST)
        // JobActionRequest is oneOf: assign (with technicianId), or the other actions.
        val statusChange =
            contract
                .schema("JobActionRequest")
                .at("oneOf")
                .jsonArray
                .map { it.jsonObject }
                .single { "technicianId" !in it.at("properties").jsonObject }
        assertFits(ActionRequest.serializer().descriptor, statusChange, Direction.REQUEST)
    }

    @Test
    fun `the multipart forms use the API's part names`() {
        val forms =
            mapOf(
                "/jobs/{id}/complete" to CompleteForm.ALL,
                "/jobs/{id}/photos" to PhotoForm.ALL,
            )
        forms.forEach { (path, parts) ->
            val schema = requestBody(path, "multipart/form-data")
            assertEquals(path, schema.at("properties").jsonObject.keys, parts)
            val required = schema.at("required").jsonArray.map { it.jsonPrimitive.content }
            assertTrue("$path requires $required", parts.containsAll(required))
        }
    }

    @Test
    fun `the app checks the API's limits`() {
        val complete = requestBody("/jobs/{id}/complete", "multipart/form-data").at("properties")
        assertEquals(complete.at("signerName", "maxLength").jsonPrimitive.int, ApiLimits.SIGNER_NAME_MAX)
        val notes =
            complete
                .at("notes", "anyOf")
                .jsonArray
                .single { "maxLength" in it.jsonObject }
        assertEquals(notes.at("maxLength").jsonPrimitive.int, ApiLimits.NOTES_MAX)
    }

    @Test
    fun `the ids the app makes are accepted by the API`() {
        val opId = requestBody("/jobs/{id}/complete", "multipart/form-data").at("properties", "opId", "pattern")
        val clientId = requestBody("/jobs/{id}/photos", "multipart/form-data").at("properties", "clientId", "pattern")
        repeat(20) {
            val id = ClientIds.next()
            assertTrue(id, Regex(opId.jsonPrimitive.content).matches(id))
            assertTrue(id, Regex(clientId.jsonPrimitive.content).matches(id))
        }
    }
}
