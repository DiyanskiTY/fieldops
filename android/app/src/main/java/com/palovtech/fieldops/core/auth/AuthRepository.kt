package com.palovtech.fieldops.core.auth

import com.palovtech.fieldops.core.api.ApiException
import com.palovtech.fieldops.core.api.FieldOpsApi
import com.palovtech.fieldops.core.api.Role
import com.palovtech.fieldops.push.DeviceRegistration
import java.io.IOException

/** Everything stored on the phone for the signed-in technician: their jobs, unsent changes and photos. */
fun interface LocalData {
    suspend fun clear()
}

sealed interface SignInResult {
    data object SignedIn : SignInResult

    data object WrongCredentials : SignInResult

    /** A dispatcher's account: they use the dashboard. */
    data object NotATechnician : SignInResult

    data object TooManyAttempts : SignInResult

    data object Offline : SignInResult

    data class Failed(
        val message: String,
    ) : SignInResult
}

/** Signing in and out of the app: the API, the session, the phone's data and its push registration. */
class AuthRepository(
    private val api: FieldOpsApi,
    private val session: Session,
    private val localData: LocalData,
    private val devices: DeviceRegistration,
) {
    suspend fun signIn(
        email: String,
        password: String,
    ): SignInResult {
        val login =
            try {
                api.login(email.trim(), password)
            } catch (_: IOException) {
                return SignInResult.Offline
            } catch (e: ApiException) {
                return when (e.code) {
                    ApiException.INVALID_CREDENTIALS -> SignInResult.WrongCredentials
                    ApiException.TOO_MANY_REQUESTS -> SignInResult.TooManyAttempts
                    else -> SignInResult.Failed(e.message.orEmpty())
                }
            }
        if (login.user.role != Role.TECHNICIAN) return SignInResult.NotATechnician

        val user = SignedInUser(login.user.id, login.user.name, login.user.email)
        // The same technician after an expired session keeps their unsent changes; anyone else starts clean.
        if (session.dataOwner() != user.id) localData.clear()
        session.signIn(user, login.accessToken, login.expiresIn)
        // Push is best effort: a failure here is tried again at the next start (see FieldOpsApp).
        devices.register()
        return SignInResult.SignedIn
    }

    /** Signs out even when the API cannot be reached; the phone keeps nothing of the technician's. */
    suspend fun signOut() {
        devices.unregister()
        localData.clear()
        session.signOut()
    }
}
