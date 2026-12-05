package com.palovtech.fieldops.core.auth

import com.palovtech.fieldops.core.api.ApiException
import com.palovtech.fieldops.push.DeviceRegistration
import com.palovtech.fieldops.push.PushTokens
import com.palovtech.fieldops.support.DISPATCHER
import com.palovtech.fieldops.support.FakeFieldOpsApi
import com.palovtech.fieldops.support.OTHER_TECH
import com.palovtech.fieldops.support.TECH
import com.palovtech.fieldops.support.TestClock
import com.palovtech.fieldops.support.TestDataStores
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import java.time.Instant

class AuthRepositoryTest {
    @get:Rule val stores = TestDataStores()

    private val api =
        FakeFieldOpsApi().apply {
            addAccount(TECH)
            addAccount(OTHER_TECH)
            addAccount(DISPATCHER)
        }
    private val pushToken = "fcm-token-0123456789abcdef"
    private val clears = mutableListOf<Long?>()
    private lateinit var session: Session
    private lateinit var auth: AuthRepository

    private suspend fun start() {
        session =
            Session(
                stores.open(),
                TestClock(Instant.parse("2026-12-04T08:00:00Z")),
                stores.writes,
            )
        session.load()
        val tokens =
            object : PushTokens {
                override suspend fun current() = pushToken
            }
        auth = AuthRepository(api, session, { clears += session.dataOwner() }, DeviceRegistration(api, tokens))
    }

    @Test
    fun `a technician signs in and the phone is registered for their push notifications`() =
        runTest {
            start()
            assertEquals(SignInResult.SignedIn, auth.signIn(TECH.email, "secret"))

            assertEquals(SessionState.SignedIn(SignedInUser(TECH.id, TECH.name, TECH.email)), session.state.value)
            assertTrue(session.token.orEmpty().isNotEmpty())
            assertEquals(setOf(pushToken), api.devices)
        }

    @Test
    fun `a dispatcher is turned away and nothing is kept`() =
        runTest {
            start()
            assertEquals(SignInResult.NotATechnician, auth.signIn(DISPATCHER.email, "secret"))

            assertEquals(SessionState.SignedOut(), session.state.value)
            assertTrue(api.devices.isEmpty())
        }

    @Test
    fun `each way a sign-in can fail is told apart`() =
        runTest {
            start()
            assertEquals(SignInResult.WrongCredentials, auth.signIn(TECH.email, "wrong"))

            api.failures += ApiException(429, ApiException.TOO_MANY_REQUESTS, "Slow down")
            assertEquals(SignInResult.TooManyAttempts, auth.signIn(TECH.email, "secret"))

            api.failures += ApiException(500, "INTERNAL_ERROR", "Something broke")
            assertEquals(SignInResult.Failed("Something broke"), auth.signIn(TECH.email, "secret"))

            api.offline = true
            assertEquals(SignInResult.Offline, auth.signIn(TECH.email, "secret"))
            assertEquals(SessionState.SignedOut(), session.state.value)
        }

    @Test
    fun `push that cannot be registered does not stop the sign-in`() =
        runTest {
            start()
            api.failOnce["register"] = java.io.IOException("offline for a moment")
            assertEquals(SignInResult.SignedIn, auth.signIn(TECH.email, "secret"))
            assertTrue(api.devices.isEmpty())
        }

    @Test
    fun `another technician starts from nothing, the same one keeps their data`() =
        runTest {
            start()
            auth.signIn(TECH.email, "secret")
            assertEquals(listOf<Long?>(null), clears)

            session.onRejected(checkNotNull(session.token))
            auth.signIn(TECH.email, "secret")
            assertEquals("the same technician after an expired session", 1, clears.size)

            session.onRejected(checkNotNull(session.token))
            auth.signIn(OTHER_TECH.email, "secret")
            assertEquals(listOf(null, TECH.id), clears)
            assertEquals(OTHER_TECH.id, session.dataOwner())
        }

    @Test
    fun `signing out stops push while the token still works, then forgets everything`() =
        runTest {
            start()
            auth.signIn(TECH.email, "secret")
            api.calls.clear()

            auth.signOut()
            assertEquals(listOf("unregister $pushToken"), api.calls)
            assertTrue(api.devices.isEmpty())
            assertEquals(listOf(null, TECH.id), clears)
            assertEquals(SessionState.SignedOut(), session.state.value)
        }

    @Test
    fun `signing out works without the API`() =
        runTest {
            start()
            auth.signIn(TECH.email, "secret")
            api.offline = true

            auth.signOut()
            assertEquals(SessionState.SignedOut(), session.state.value)
            assertEquals(2, clears.size)
        }
}
