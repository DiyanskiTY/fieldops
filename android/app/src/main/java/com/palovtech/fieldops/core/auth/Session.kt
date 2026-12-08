package com.palovtech.fieldops.core.auth

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import com.palovtech.fieldops.core.api.TokenHolder
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import java.time.Clock
import java.time.Instant

/** The technician signed in on this phone. */
data class SignedInUser(
    val id: Long,
    val name: String,
    val email: String,
)

sealed interface SessionState {
    /** Not read from the phone's storage yet. */
    data object Loading : SessionState

    /** [expiredEmail] is set when the API stopped taking the login token (sign in again; nothing local is lost). */
    data class SignedOut(
        val expiredEmail: String? = null,
    ) : SessionState

    data class SignedIn(
        val user: SignedInUser,
    ) : SessionState
}

/**
 * Who is signed in, with their login token, kept in DataStore so it survives a restart. It also
 * remembers whose jobs are stored on the phone ([dataOwner]), so another technician signing in
 * starts from nothing while the same one keeps their unsent changes.
 */
class Session(
    private val store: DataStore<Preferences>,
    private val clock: Clock,
    private val scope: CoroutineScope,
) : TokenHolder {
    /** The user stays after their token is rejected, so the app can say whose session expired. */
    private data class Memory(
        val user: SignedInUser?,
        val token: String?,
    ) {
        fun toState(): SessionState =
            if (user != null && token != null) SessionState.SignedIn(user) else SessionState.SignedOut(user?.email)
    }

    private val lock = Any()

    @Volatile private var memory = Memory(null, null)
    private val mutableState = MutableStateFlow<SessionState>(SessionState.Loading)

    val state: StateFlow<SessionState> = mutableState.asStateFlow()

    override val token: String? get() = memory.token

    private fun remember(change: (Memory) -> Memory) =
        synchronized(lock) {
            memory = change(memory)
            mutableState.value = memory.toState()
        }

    /** Reads the session from storage; a token that has expired meanwhile counts as rejected. */
    suspend fun load() {
        val stored = store.data.first()
        val id = stored[USER_ID]
        val name = stored[USER_NAME]
        val email = stored[USER_EMAIL]
        val user = if (id != null && name != null && email != null) SignedInUser(id, name, email) else null
        val expiresAt = stored[EXPIRES_AT]?.let(Instant::ofEpochSecond)
        val token = stored[TOKEN]?.takeIf { expiresAt != null && expiresAt > clock.instant() }
        if (token == null && stored[TOKEN] != null) forgetToken()
        remember { Memory(user, token) }
    }

    /**
     * The session once it has been read from storage. A service or worker the phone starts the
     * app's process for waits for it: before, no request carries the token.
     */
    suspend fun awaitLoaded(): SessionState = state.first { it != SessionState.Loading }

    /** The user whose jobs are stored on the phone, signed in or not. */
    suspend fun dataOwner(): Long? = store.data.first()[DATA_OWNER]

    suspend fun signIn(
        user: SignedInUser,
        token: String,
        expiresInSeconds: Long,
    ) {
        store.edit {
            it[USER_ID] = user.id
            it[USER_NAME] = user.name
            it[USER_EMAIL] = user.email
            it[TOKEN] = token
            it[EXPIRES_AT] = clock.instant().plusSeconds(expiresInSeconds).epochSecond
            it[DATA_OWNER] = user.id
        }
        remember { Memory(user, token) }
    }

    suspend fun signOut() {
        store.edit { it.clear() }
        remember { Memory(null, null) }
    }

    /** Called on OkHttp's thread: the state changes at once, storage follows. */
    override fun onRejected(rejectedToken: String) {
        var rejected = false
        remember { current ->
            if (current.token == rejectedToken) {
                rejected = true
                current.copy(token = null)
            } else {
                current
            }
        }
        if (rejected) scope.launch { forgetToken(rejectedToken) }
    }

    private suspend fun forgetToken(only: String? = null) {
        store.edit {
            if (only == null || it[TOKEN] == only) {
                it.remove(TOKEN)
                it.remove(EXPIRES_AT)
            }
        }
    }

    private companion object {
        val USER_ID = longPreferencesKey("user_id")
        val USER_NAME = stringPreferencesKey("user_name")
        val USER_EMAIL = stringPreferencesKey("user_email")
        val TOKEN = stringPreferencesKey("token")
        val EXPIRES_AT = longPreferencesKey("token_expires_at")
        val DATA_OWNER = longPreferencesKey("data_owner")
    }
}
