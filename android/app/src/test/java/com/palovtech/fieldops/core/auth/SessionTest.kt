package com.palovtech.fieldops.core.auth

import com.palovtech.fieldops.support.TestClock
import com.palovtech.fieldops.support.TestDataStores
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.job
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import java.time.Instant

class SessionTest {
    @get:Rule val stores = TestDataStores()

    private val clock = TestClock(Instant.parse("2026-12-04T08:00:00Z"))
    private val writes = stores.writes
    private val georgi = SignedInUser(2, "Georgi Ivanov", "tech1@fieldops.local")

    private suspend fun awaitWrites() = stores.awaitWrites()

    @Test
    fun `it is loading until read, then signed out when nothing is stored`() =
        runTest {
            val session = Session(stores.open(), clock, writes)
            assertEquals(SessionState.Loading, session.state.value)

            session.load()
            assertEquals(SessionState.SignedOut(), session.state.value)
            assertNull(session.token)
            assertNull(session.dataOwner())
        }

    @Test
    fun `a sign-in survives a restart`() =
        runTest {
            Session(stores.open(), clock, writes).apply {
                load()
                signIn(georgi, "t1", expiresInSeconds = 3600)
                assertEquals(SessionState.SignedIn(georgi), state.value)
                assertEquals("t1", token)
            }
            stores.restart()

            val again = Session(stores.open(), clock, writes).apply { load() }
            assertEquals(SessionState.SignedIn(georgi), again.state.value)
            assertEquals("t1", again.token)
            assertEquals(georgi.id, again.dataOwner())
        }

    @Test
    fun `a token that expired while the app was closed signs out, keeping the technician's data`() =
        runTest {
            Session(stores.open(), clock, writes).apply {
                load()
                signIn(georgi, "t1", expiresInSeconds = 3600)
            }
            stores.restart()
            clock.instant = clock.instant.plusSeconds(3600)

            val later = Session(stores.open(), clock, writes).apply { load() }
            assertEquals(SessionState.SignedOut(expiredEmail = georgi.email), later.state.value)
            assertNull(later.token)
            assertEquals(georgi.id, later.dataOwner())
        }

    @Test
    fun `a token the API rejects signs out at once, and stays out after a restart`() =
        runTest {
            val session = Session(stores.open(), clock, writes).apply { load() }
            session.signIn(georgi, "t1", expiresInSeconds = 3600)

            session.onRejected("t1")
            assertEquals(SessionState.SignedOut(expiredEmail = georgi.email), session.state.value)
            assertNull(session.token)

            awaitWrites()
            stores.restart()
            val again = Session(stores.open(), clock, writes).apply { load() }
            assertEquals(SessionState.SignedOut(expiredEmail = georgi.email), again.state.value)
        }

    @Test
    fun `a late rejection of an older token leaves the new sign-in alone`() =
        runTest {
            val session = Session(stores.open(), clock, writes).apply { load() }
            session.signIn(georgi, "old", expiresInSeconds = 3600)
            session.signIn(georgi, "new", expiresInSeconds = 3600)

            session.onRejected("old")
            assertEquals("new", session.token)
            assertEquals(SessionState.SignedIn(georgi), session.state.value)
        }

    @Test
    fun `signing out forgets the technician and whose data the phone had`() =
        runTest {
            val session = Session(stores.open(), clock, writes).apply { load() }
            session.signIn(georgi, "t1", expiresInSeconds = 3600)

            session.signOut()
            assertEquals(SessionState.SignedOut(), session.state.value)
            assertNull(session.token)
            assertNull(session.dataOwner())
        }
}
