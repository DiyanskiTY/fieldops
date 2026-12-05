package com.palovtech.fieldops.push

import com.palovtech.fieldops.core.api.ApiException
import com.palovtech.fieldops.core.api.FieldOpsApi
import java.io.IOException

/**
 * Tells the API which phone gets the signed-in technician's push notifications. Push is a
 * convenience: when the API cannot be told, the app still works and tries again at the next start.
 */
class DeviceRegistration(
    private val api: FieldOpsApi,
    private val pushTokens: PushTokens,
) {
    enum class Outcome { SENT, PUSH_OFF, FAILED }

    /** Registers [token], or this phone's current one. */
    suspend fun register(token: String? = null): Outcome = send(token) { api.registerDevice(it) }

    /** Stops push to this phone (at sign-out, while the login token still works). */
    suspend fun unregister(): Outcome = send(null) { api.unregisterDevice(it) }

    private suspend fun send(
        token: String?,
        call: suspend (String) -> Unit,
    ): Outcome =
        try {
            val address = token ?: pushTokens.current() ?: return Outcome.PUSH_OFF
            call(address)
            Outcome.SENT
        } catch (_: IOException) {
            Outcome.FAILED
        } catch (_: ApiException) {
            Outcome.FAILED
        }
}
