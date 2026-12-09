package com.palovtech.fieldops.shift

import com.palovtech.fieldops.core.api.ApiException
import com.palovtech.fieldops.core.api.LocationReading
import com.palovtech.fieldops.core.auth.Session
import com.palovtech.fieldops.core.auth.SignedInUser
import com.palovtech.fieldops.jobs.SendResult
import com.palovtech.fieldops.support.FakeFieldOpsApi
import com.palovtech.fieldops.support.RecordingSends
import com.palovtech.fieldops.support.TECH
import com.palovtech.fieldops.support.TestClock
import com.palovtech.fieldops.support.TestDataStores
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import java.time.Instant

/** The technician's shift and the positions sent during it, against a fake API and a fake GPS. */
class ShiftTrackerTest {
    @get:Rule val stores = TestDataStores()

    private val clock = TestClock(Instant.parse("2026-12-04T08:00:00Z"))
    private val api = FakeFieldOpsApi()
    private val sends = RecordingSends()
    private val gps = MutableSharedFlow<LocationReading>()
    private lateinit var session: Session
    private lateinit var shift: ShiftTracker

    private suspend fun start() {
        session = Session(stores.open("session"), clock, stores.writes)
        session.load()
        session.signIn(SignedInUser(TECH.id, TECH.name, TECH.email), "token", 3600)
        api.token = { session.token }
        shift = ShiftTracker(stores.open("shift"), api, session, sends, clock)
        shift.load()
    }

    private fun here(lat: Double = 42.4246) = LocationReading(lat, 25.6306, 8.0)

    /** The phone's GPS reports [reading] (once tracking listens), [seconds] after the last one. */
    private suspend fun TestScope.moveTo(
        reading: LocationReading,
        seconds: Long = 30,
    ) {
        clock.instant = clock.instant.plusSeconds(seconds)
        gps.subscriptionCount.first { it > 0 }
        gps.emit(reading)
        runCurrent()
    }

    @Test
    fun `a shift starts and ends on the phone and at the API`() =
        runTest {
            start()
            shift.start()
            assertTrue(shift.onShift.value)
            assertTrue(api.onShift)

            shift.stop()
            assertFalse(shift.onShift.value)
            assertFalse(api.onShift)
        }

    @Test
    fun `every change is handed to the background sender too, so one cut short is still told`() =
        runTest {
            start()
            shift.start()
            assertEquals(1, sends.requests)
            api.calls.clear()
            assertEquals("told already: nothing more goes", SendResult.ALL_SENT, shift.sync())
            assertTrue(api.calls.isEmpty())
        }

    @Test
    fun `after a restart, a change the API was not told of asks for a sending again`() =
        runTest {
            start()
            api.offline = true
            shift.start()
            stores.restart()

            val again = ShiftTracker(stores.open("shift"), api, session, sends, clock)
            again.load()
            assertEquals(2, sends.requests)
        }

    @Test
    fun `an end made while the API refused the start is still told`() =
        runTest {
            start()
            api.failOnce["shift start"] = ApiException(403, "FORBIDDEN", "Technicians only")
            api.onCall["shift start"] = {
                launch { shift.stop() }
                shift.onShift.first { !it }
            }
            shift.start()
            runCurrent()
            assertTrue("shift stop" in api.calls)
        }

    @Test
    fun `offline the shift starts on the phone, and the API is told once it can be`() =
        runTest {
            start()
            api.offline = true
            shift.start()
            assertTrue(shift.onShift.value)
            assertFalse(api.onShift)
            assertEquals("the background sender is asked to tell it", 1, sends.requests)

            assertEquals(SendResult.RETRY_LATER, shift.sync())
            api.offline = false
            assertEquals(SendResult.ALL_SENT, shift.sync())
            assertTrue(api.onShift)
            api.calls.clear()
            assertEquals(SendResult.ALL_SENT, shift.sync())
            assertTrue("told once", api.calls.isEmpty())
        }

    @Test
    fun `a shift ended offline still ends at the API`() =
        runTest {
            start()
            shift.start()
            api.offline = true
            shift.stop()
            api.offline = false

            assertEquals(SendResult.ALL_SENT, shift.sync())
            assertFalse(api.onShift)
        }

    @Test
    fun `the shift stays on when the app is restarted`() =
        runTest {
            start()
            shift.start()
            stores.restart()

            val again = ShiftTracker(stores.open("shift"), api, session, sends, clock)
            again.load()
            assertTrue(again.onShift.value)
        }

    @Test
    fun `positions go during the shift, and tracking ends with it`() =
        runTest {
            start()
            shift.start()
            val tracking = launch { shift.track { gps } }

            moveTo(here(42.4246))
            moveTo(here(42.4250))
            assertEquals(listOf(42.4246, 42.4250), api.positions.map { it.lat })

            shift.stop()
            runCurrent()
            assertTrue(tracking.isCompleted)
            assertFalse(api.onShift)
        }

    @Test
    fun `off shift nothing is tracked`() =
        runTest {
            start()
            val tracking = launch { shift.track { gps } }
            runCurrent()
            assertTrue(tracking.isCompleted)
            assertEquals(0, gps.subscriptionCount.value)
        }

    @Test
    fun `at most one position every 15 seconds`() =
        runTest {
            start()
            shift.start()
            launch { shift.track { gps } }

            moveTo(here(42.1), seconds = 0)
            moveTo(here(42.2), seconds = 5)
            moveTo(here(42.3), seconds = 5)
            moveTo(here(42.4), seconds = 10)
            assertEquals(listOf(42.1, 42.4), api.positions.map { it.lat })
            shift.stop()
        }

    @Test
    fun `a position that cannot go is dropped, as only the latest one matters`() =
        runTest {
            start()
            shift.start()
            launch { shift.track { gps } }

            api.offline = true
            moveTo(here(42.1))
            api.offline = false
            moveTo(here(42.2), seconds = 1)
            assertEquals(listOf(42.2), api.positions.map { it.lat })
            shift.stop()
        }

    @Test
    fun `after the API restarted and forgot the shift, it is started again`() =
        runTest {
            start()
            shift.start()
            launch { shift.track { gps } }

            api.onShift = false
            moveTo(here())
            assertTrue(api.onShift)
            assertEquals(1, api.positions.size)
            shift.stop()
        }

    @Test
    fun `tracking ends when the technician signs out`() =
        runTest {
            start()
            shift.start()
            val tracking = launch { shift.track { gps } }
            runCurrent()

            session.signOut()
            runCurrent()
            assertTrue(tracking.isCompleted)
        }

    @Test
    fun `sharing follows the shift and the sign-in, so signing in again during a shift shares again`() =
        runTest {
            start()
            val seen = mutableListOf<Boolean>()
            backgroundScope.launch { shift.sharing.collect { seen += it } }
            runCurrent()
            shift.start()
            runCurrent()

            // The login token expired mid-shift: the shift stays on, nothing is shared until sign-in.
            session.onRejected("token")
            runCurrent()
            session.signIn(SignedInUser(TECH.id, TECH.name, TECH.email), "token-2", 3600)
            runCurrent()
            shift.stop()
            runCurrent()
            assertEquals(listOf(false, true, false, true, false), seen)
        }

    @Test
    fun `sign-out forgets the shift`() =
        runTest {
            start()
            shift.start()
            shift.clear()
            assertFalse(shift.onShift.value)
            assertEquals(SendResult.ALL_SENT, shift.sync())
        }
}
