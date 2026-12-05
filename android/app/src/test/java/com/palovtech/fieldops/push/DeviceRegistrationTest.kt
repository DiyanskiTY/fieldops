package com.palovtech.fieldops.push

import com.palovtech.fieldops.core.api.ApiException
import com.palovtech.fieldops.support.FakeFieldOpsApi
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class DeviceRegistrationTest {
    private val api = FakeFieldOpsApi()
    private val token = "fcm-token-0123456789abcdef"
    private val fcm =
        object : PushTokens {
            override suspend fun current() = token
        }

    @Test
    fun `with push off nothing is sent`() =
        runTest {
            val devices = DeviceRegistration(api, PushOff)
            assertEquals(DeviceRegistration.Outcome.PUSH_OFF, devices.register())
            assertEquals(DeviceRegistration.Outcome.PUSH_OFF, devices.unregister())
            assertTrue(api.calls.isEmpty())
        }

    @Test
    fun `the phone's current token is registered`() =
        runTest {
            assertEquals(DeviceRegistration.Outcome.SENT, DeviceRegistration(api, fcm).register())
            assertEquals(setOf(token), api.devices)
        }

    @Test
    fun `a new token from FCM is registered as it is`() =
        runTest {
            DeviceRegistration(api, fcm).register("fcm-token-new-000000000000")
            assertEquals(setOf("fcm-token-new-000000000000"), api.devices)
        }

    @Test
    fun `an API that cannot be told is reported, not thrown`() =
        runTest {
            val devices = DeviceRegistration(api, fcm)
            api.offline = true
            assertEquals(DeviceRegistration.Outcome.FAILED, devices.register())

            api.offline = false
            api.failures += ApiException(500, "INTERNAL_ERROR", "broken")
            assertEquals(DeviceRegistration.Outcome.FAILED, devices.register())
        }

    @Test
    fun `unregistering stops push to this phone`() =
        runTest {
            val devices = DeviceRegistration(api, fcm)
            devices.register()

            assertEquals(DeviceRegistration.Outcome.SENT, devices.unregister())
            assertTrue(api.devices.isEmpty())
            api.offline = true
            assertEquals(DeviceRegistration.Outcome.FAILED, devices.unregister())
        }
}
