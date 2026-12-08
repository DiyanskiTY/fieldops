package com.palovtech.fieldops.core.api

import kotlinx.coroutines.test.runTest
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.IOException
import java.time.Instant

/** RetrofitFieldOpsApi against a fake server: what goes over the wire, and how answers are read. */
class FieldOpsApiTest {
    @get:Rule val temp = TemporaryFolder()

    private val server = MockWebServer()
    private val tokens = FakeTokens()
    private lateinit var api: FieldOpsApi

    private class FakeTokens : TokenHolder {
        override var token: String? = null
        val rejected = mutableListOf<String>()

        override fun onRejected(rejectedToken: String) {
            rejected += rejectedToken
            token = null
        }
    }

    @Before
    fun start() {
        server.start()
        val client = OkHttpClient.Builder().addInterceptor(AuthInterceptor(tokens)).build()
        api = RetrofitFieldOpsApi(server.url("/api/").toString(), client)
    }

    @After
    fun stop() = server.close()

    private fun answer(
        code: Int,
        body: String,
    ) = server.enqueue(
        MockResponse
            .Builder()
            .code(code)
            .addHeader("Content-Type", "application/json")
            .body(body)
            .build(),
    )

    private fun jobJson(): String = checkNotNull(javaClass.getResource("/api/job-detail.json")).readText()

    private fun RecordedRequest.text(): String = body?.utf8().orEmpty()

    /** The text parts of a multipart body, by name (file parts are left out). */
    private fun formFields(body: String): Map<String, String> =
        Regex("Content-Disposition: form-data; name=\"([^\"]+)\"\r\n\r\n([^\r]*)\r\n")
            .findAll(body)
            .associate { it.groupValues[1] to it.groupValues[2] }

    private suspend fun expectApiError(call: suspend () -> Unit): ApiException {
        try {
            call()
        } catch (e: ApiException) {
            return e
        }
        fail("expected an ApiException")
        error("unreachable")
    }

    @Test
    fun `login posts the credentials without a token and reads the answer`() =
        runTest {
            answer(
                200,
                """{"accessToken":"t1","tokenType":"Bearer","expiresIn":43200,
                   "user":{"id":2,"name":"Georgi Ivanov","email":"tech1@fieldops.local","role":"technician"}}""",
            )
            val login = api.login("tech1@fieldops.local", "secret")

            assertEquals("t1", login.accessToken)
            assertEquals(Role.TECHNICIAN, login.user.role)
            val request = server.takeRequest()
            assertEquals("POST", request.method)
            assertEquals("/api/auth/login", request.url.encodedPath)
            assertEquals("""{"email":"tech1@fieldops.local","password":"secret"}""", request.text())
            assertNull(request.headers["Authorization"])
        }

    @Test
    fun `a signed-in request carries the token`() =
        runTest {
            tokens.token = "t1"
            answer(200, jobJson())
            api.job(7)
            assertEquals("Bearer t1", server.takeRequest().headers["Authorization"])
        }

    @Test
    fun `a job reads the API's whole answer, fields the app does not use included`() =
        runTest {
            answer(200, jobJson())
            val job = api.job(7)

            assertEquals(JobStatus.IN_PROGRESS, job.status)
            assertEquals("Хотел Верея", job.customer.name)
            assertEquals(Instant.parse("2026-12-04T07:00:00Z"), job.windowStart)
            assertEquals("2026-12-04T07:31:12.345Z", job.updatedAt)
            assertEquals(listOf(JobAction.COMPLETE), job.allowedActions)
            assertEquals(1, job.events.size)
            assertEquals("/api/files/photos/7/5.jpg?exp=1796000000&sig=abc", job.photos.single().url)
        }

    @Test
    fun `the job list asks for a window and statuses`() =
        runTest {
            answer(200, """{"data":[]}""")
            api.jobs(
                JobQuery(
                    from = Instant.parse("2026-12-03T22:00:00Z"),
                    to = Instant.parse("2026-12-11T22:00:00Z"),
                    statuses = setOf(JobStatus.ASSIGNED, JobStatus.EN_ROUTE),
                ),
            )
            val url = server.takeRequest().url
            assertEquals("/api/jobs", url.encodedPath)
            assertEquals("2026-12-03T22:00:00Z", url.queryParameter("from"))
            assertEquals("2026-12-11T22:00:00Z", url.queryParameter("to"))
            assertEquals(
                setOf("assigned", "en_route"),
                url
                    .queryParameter("status")
                    .orEmpty()
                    .split(",")
                    .toSet(),
            )
        }

    @Test
    fun `a job list without a window or statuses sends no query`() =
        runTest {
            answer(200, """{"data":[]}""")
            api.jobs(JobQuery())
            assertNull(server.takeRequest().url.query)
        }

    @Test
    fun `an action sends the opId and the last updatedAt the app saw`() =
        runTest {
            answer(200, jobJson())
            api.act(
                7,
                ActionRequest(
                    StatusAction.ARRIVE,
                    opId = "op-12345678",
                    expectedUpdatedAt = "2026-12-04T07:00:00.000Z",
                ),
            )

            val request = server.takeRequest()
            assertEquals("/api/jobs/7/actions", request.url.encodedPath)
            assertEquals(
                """{"action":"arrive","opId":"op-12345678","expectedUpdatedAt":"2026-12-04T07:00:00.000Z"}""",
                request.text(),
            )
        }

    @Test
    fun `an error answer becomes an ApiException with the API's code and details`() =
        runTest {
            answer(
                409,
                """{"error":{"code":"STALE_JOB","message":"The job changed","details":[{"field":"expectedUpdatedAt","message":"is older"}]}}""",
            )
            val error = expectApiError { api.job(7) }

            assertEquals(409, error.status)
            assertEquals(ApiException.STALE_JOB, error.code)
            assertEquals("The job changed", error.message)
            assertEquals(listOf(FieldIssue("expectedUpdatedAt", "is older")), error.details)
        }

    @Test
    fun `an error that is not the API's JSON still says what happened`() =
        runTest {
            server.enqueue(
                MockResponse
                    .Builder()
                    .code(502)
                    .body("<html>Bad gateway</html>")
                    .build(),
            )
            val error = expectApiError { api.job(7) }

            assertEquals(502, error.status)
            assertEquals(ApiException.BAD_RESPONSE, error.code)
        }

    @Test
    fun `a success the app cannot read is a BAD_RESPONSE, not a crash`() =
        runTest {
            answer(200, """{"id":"seven"}""")
            assertEquals(ApiException.BAD_RESPONSE, expectApiError { api.job(7) }.code)
        }

    @Test
    fun `a 401 to a signed-in request is reported, a wrong password is not`() =
        runTest {
            answer(401, """{"error":{"code":"INVALID_CREDENTIALS","message":"Wrong email or password"}}""")
            assertEquals(ApiException.INVALID_CREDENTIALS, expectApiError { api.login("a@b.c", "x") }.code)
            assertTrue(tokens.rejected.isEmpty())

            tokens.token = "old"
            answer(401, """{"error":{"code":"UNAUTHORIZED","message":"Sign in again"}}""")
            assertEquals(ApiException.UNAUTHORIZED, expectApiError { api.job(7) }.code)
            assertEquals(listOf("old"), tokens.rejected)
        }

    @Test
    fun `complete sends the form and the signature PNG as multipart`() =
        runTest {
            val png = temp.newFile("signature.png").apply { writeBytes(byteArrayOf(1, 2, 3)) }
            answer(200, jobJson())
            api.complete(
                7,
                Completion(
                    signerName = "Ivan Petrov",
                    notes = "Replaced the filter.",
                    opId = "op-12345678",
                    expectedUpdatedAt = "2026-12-04T07:31:12.345Z",
                    signaturePng = png,
                ),
            )

            val request = server.takeRequest()
            assertEquals("/api/jobs/7/complete", request.url.encodedPath)
            assertTrue(request.headers["Content-Type"].orEmpty().startsWith("multipart/form-data"))
            val body = request.text()
            assertEquals(
                mapOf(
                    "signerName" to "Ivan Petrov",
                    "notes" to "Replaced the filter.",
                    "opId" to "op-12345678",
                    "expectedUpdatedAt" to "2026-12-04T07:31:12.345Z",
                ),
                formFields(body),
            )
            assertTrue(body, body.contains("name=\"signature\"; filename=\"signature.png\""))
            assertTrue(body, body.contains("Content-Type: image/png"))
        }

    @Test
    fun `complete leaves notes out when there are none`() =
        runTest {
            val png = temp.newFile("signature.png").apply { writeBytes(byteArrayOf(1)) }
            answer(200, jobJson())
            api.complete(7, Completion("Ivan Petrov", null, "op-12345678", "2026-12-04T07:31:12.345Z", png))
            assertFalse("notes" in formFields(server.takeRequest().text()))
        }

    @Test
    fun `a photo goes with its clientId and when it was taken`() =
        runTest {
            val jpeg = temp.newFile("p.jpg").apply { writeBytes(byteArrayOf(9, 9)) }
            answer(201, """{"id":6,"url":"/api/files/photos/7/6.jpg?exp=1&sig=x","takenAt":"2026-12-04T07:45:00Z"}""")
            val photo = api.addPhoto(7, PhotoUpload("client-0001", Instant.parse("2026-12-04T07:45:00Z"), jpeg))

            assertEquals(6, photo.id)
            val body = server.takeRequest().text()
            assertEquals(mapOf("clientId" to "client-0001", "takenAt" to "2026-12-04T07:45:00Z"), formFields(body))
            assertTrue(body, body.contains("name=\"photo\"; filename=\"p.jpg\""))
            assertTrue(body, body.contains("Content-Type: image/jpeg"))
        }

    @Test
    fun `devices are registered and removed by their token`() =
        runTest {
            tokens.token = "t1"
            server.enqueue(MockResponse.Builder().code(204).build())
            server.enqueue(MockResponse.Builder().code(204).build())
            api.registerDevice("fcm:token_ABC-123")
            api.unregisterDevice("fcm:token_ABC-123")

            val put = server.takeRequest()
            assertEquals("PUT", put.method)
            assertEquals("fcm:token_ABC-123", put.url.pathSegments.last())
            assertEquals("DELETE", server.takeRequest().method)
        }

    @Test
    fun `an API that cannot be reached is an IOException`() =
        runTest {
            server.close()
            try {
                api.job(7)
                fail("expected an IOException")
            } catch (_: IOException) {
            }
        }

    @Test
    fun `file links resolve against the API's origin`() {
        val links = FileLinks("http://10.0.2.2:3200/api/")
        assertEquals(
            "http://10.0.2.2:3200/api/files/photos/7/5.jpg?exp=1&sig=a",
            links.resolve("/api/files/photos/7/5.jpg?exp=1&sig=a"),
        )
        assertEquals("https://x.test/a.png", links.resolve("https://x.test/a.png"))
    }

    @Test
    fun `values from an API newer than the app read as unknown, not as a broken answer`() =
        runTest {
            val newer =
                jobJson()
                    .replace("\"status\": \"in_progress\"", "\"status\": \"on_hold\"")
                    .replace("\"priority\": \"high\"", "\"priority\": \"critical\"")
                    .replace("\"allowedActions\": [\"complete\"]", "\"allowedActions\": [\"pause\", \"complete\"]")
                    .replace("\"kind\": \"arrive\"", "\"kind\": \"reopen\"")
                    .replace("\"toStatus\": \"in_progress\"", "\"toStatus\": \"on_hold\"")
            answer(200, newer)

            val job = api.job(7)
            assertEquals(JobStatus.UNKNOWN, job.status)
            assertEquals(Priority.UNKNOWN, job.priority)
            assertEquals(listOf(JobAction.UNKNOWN, JobAction.COMPLETE), job.allowedActions)
            assertEquals(EventKind.UNKNOWN, job.events.single().kind)
            assertEquals(JobStatus.UNKNOWN, job.events.single().toStatus)
        }

    @Test
    fun `a shift starts and ends with empty posts, and the position goes as JSON`() =
        runTest {
            tokens.token = "t1"
            repeat(3) { server.enqueue(MockResponse.Builder().code(204).build()) }

            api.startShift()
            api.reportLocation(LocationReading(42.4246, 25.6306, 8.5))
            api.stopShift()

            val start = server.takeRequest()
            assertEquals("POST /api/me/shift/start", "${start.method} ${start.url.encodedPath}")
            assertEquals("", start.text())
            val position = server.takeRequest()
            assertEquals("PUT /api/me/location", "${position.method} ${position.url.encodedPath}")
            assertEquals("""{"lat":42.4246,"lng":25.6306,"accuracy":8.5}""", position.text())
            assertEquals("POST /api/me/shift/stop", server.takeRequest().let { "${it.method} ${it.url.encodedPath}" })
        }

    @Test
    fun `off shift, a position is refused with the API's conflict`() =
        runTest {
            answer(409, """{"error":{"code":"CONFLICT","message":"Start your shift before sharing your location"}}""")
            val refused = expectApiError { api.reportLocation(LocationReading(42.42, 25.63, null)) }
            assertEquals(409, refused.status)
            assertEquals("CONFLICT", refused.code)
        }

    @Test
    fun `asks what the deployment offers before sign-in, and signs in to the demo without a password`() =
        runTest {
            answer(200, """{"demoMode":true,"demoLogin":true}""")
            assertEquals(ClientConfigDto(demoMode = true, demoLogin = true), api.clientConfig())
            assertEquals("/api/client-config", server.takeRequest().url.encodedPath)

            answer(
                200,
                """{"accessToken":"t","tokenType":"Bearer","expiresIn":3600,
                   "user":{"id":2,"name":"Georgi Ivanov","email":"tech1@fieldops.local","role":"technician"}}""",
            )
            assertEquals("tech1@fieldops.local", api.demoLogin(Role.TECHNICIAN).user.email)
            val request = server.takeRequest()
            assertEquals("POST /api/auth/demo", "${request.method} ${request.url.encodedPath}")
            assertEquals("""{"role":"technician"}""", request.text())
        }
}
