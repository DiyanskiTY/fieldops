package com.palovtech.fieldops.core.auth

import com.palovtech.fieldops.core.api.ApiException
import com.palovtech.fieldops.core.api.FieldOpsApi
import com.palovtech.fieldops.core.api.LoginResponse
import com.palovtech.fieldops.core.api.Role
import com.palovtech.fieldops.push.DeviceRegistration
import com.palovtech.fieldops.shift.ShiftTracker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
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
    private val shift: ShiftTracker,
    /** The app's own scope: a sign-out goes to the end even when the screen that asked for it goes away. */
    private val scope: CoroutineScope,
) {
    suspend fun signIn(
        email: String,
        password: String,
    ): SignInResult = signInWith { api.login(email.trim(), password) }

    /** Whether the API offers its demo technician (GET /client-config); not when it cannot be asked. */
    suspend fun demoOffered(): Boolean =
        try {
            api.clientConfig().demoLogin
        } catch (_: IOException) {
            false
        } catch (_: ApiException) {
            false
        }

    /** As the demo technician, without a password (the public demo, and development). */
    suspend fun signInAsDemo(): SignInResult = signInWith { api.demoLogin(Role.TECHNICIAN) }

    private suspend fun signInWith(call: suspend () -> LoginResponse): SignInResult {
        val login =
            try {
                call()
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

    /**
     * Signs out even when the API cannot be reached; the phone keeps nothing of the technician's.
     * First what needs the token (the shift ends, push off), then the session ends (no request
     * carries the token any more, and live updates and the location service stop), then the phone
     * is wiped: a load still on its way can no longer put the jobs back. Runs to the end in the
     * app's scope.
     */
    suspend fun signOut() =
        scope
            .async {
                shift.stop()
                devices.unregister()
                session.signOut()
                localData.clear()
            }.await()
}
