package com.palovtech.fieldops.ui.login

import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.clearText
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.palovtech.fieldops.core.auth.AuthRepository
import com.palovtech.fieldops.core.auth.Session
import com.palovtech.fieldops.core.auth.SessionState
import com.palovtech.fieldops.core.auth.SignInResult
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

data class LoginUiState(
    val busy: Boolean = false,
    /** Why the last attempt failed (never [SignInResult.SignedIn]). */
    val error: SignInResult? = null,
    /** The API stopped taking the technician's token: they sign in again, and nothing local is lost. */
    val expired: Boolean = false,
    /** Whether the API has answered if it offers its demo. */
    val demoChecked: Boolean = false,
    /** "Try the demo": the API signs in its demo technician without a password. */
    val demoOffered: Boolean = false,
)

/**
 * The login screen. A successful sign-in changes the session, and the app's navigation follows it.
 * The fields are TextFieldState, so they get their keystrokes back in the same frame.
 */
@HiltViewModel
class LoginViewModel
    @Inject
    constructor(
        private val auth: AuthRepository,
        session: Session,
    ) : ViewModel() {
        private val expiredEmail = expiredEmail(session)

        val email = TextFieldState(expiredEmail.orEmpty())
        val password = TextFieldState()

        private val mutableState =
            MutableStateFlow(LoginUiState(expired = expiredEmail != null))
        val state: StateFlow<LoginUiState> = mutableState.asStateFlow()

        val canSubmit: Boolean
            get() = email.text.isNotBlank() && password.text.isNotEmpty() && !mutableState.value.busy

        /** The technician is typing again: the last error no longer applies. */
        fun clearError() = mutableState.update { it.copy(error = null) }

        init {
            viewModelScope.launch {
                val offered = auth.demoOffered()
                mutableState.update { it.copy(demoChecked = true, demoOffered = offered) }
            }
        }

        fun signIn() {
            if (!canSubmit) return
            val address = email.text.toString()
            val secret = password.text.toString()
            run { auth.signIn(address, secret) }
        }

        fun tryDemo() {
            if (!mutableState.value.busy) run { auth.signInAsDemo() }
        }

        private fun run(signIn: suspend () -> SignInResult) {
            mutableState.update { it.copy(busy = true, error = null) }
            viewModelScope.launch {
                val result = signIn()
                if (result == SignInResult.SignedIn) password.clearText()
                mutableState.update {
                    if (result == SignInResult.SignedIn) {
                        it.copy(busy = false, expired = false)
                    } else {
                        it.copy(busy = false, error = result)
                    }
                }
            }
        }
    }

/** The email of a technician whose session expired, so they only type their password again. */
private fun expiredEmail(session: Session): String? =
    when (val state = session.state.value) {
        is SessionState.SignedOut -> state.expiredEmail
        else -> null
    }
