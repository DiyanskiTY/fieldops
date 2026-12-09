package com.palovtech.fieldops.shift

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import com.palovtech.fieldops.core.api.ApiException
import com.palovtech.fieldops.core.api.FieldOpsApi
import com.palovtech.fieldops.core.api.LocationReading
import com.palovtech.fieldops.core.auth.Session
import com.palovtech.fieldops.core.auth.SessionState
import com.palovtech.fieldops.jobs.SendRequests
import com.palovtech.fieldops.jobs.SendResult
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.IOException
import java.time.Clock
import java.time.Duration
import java.time.Instant

/**
 * The technician's shift (ADR 12): the phone shares its position only while it is on, and the
 * dispatcher sees who is working. The phone keeps whether it is on (it survives a restart of the
 * app) and tells the API; a start or end the API could not be told of is told later, by the
 * background sender ([sync]). Positions are never queued: only the latest one matters, so one
 * that cannot go is dropped. They are outside the job outbox (ADR 9).
 */
class ShiftTracker(
    private val store: DataStore<Preferences>,
    private val api: FieldOpsApi,
    private val session: Session,
    private val sends: SendRequests,
    private val clock: Clock,
) {
    private val shift = MutableStateFlow(false)
    private val telling = Mutex()
    private var lastSent: Instant? = null

    /** Whether the technician is on shift, as the phone keeps it. */
    val onShift: StateFlow<Boolean> = shift.asStateFlow()

    /**
     * Whether the phone shares its position now: on shift and signed in. A login token that
     * expires mid-shift stops the sharing; signing in again starts it again, the shift still on.
     */
    val sharing: Flow<Boolean> =
        combine(shift, session.state) { on, state -> on && state is SessionState.SignedIn }.distinctUntilChanged()

    /** Reads the shift from storage (at the app's start). */
    suspend fun load() {
        val stored = store.data.first()
        shift.value = stored[ON_SHIFT] ?: false
        // A start or end the app could not finish telling before it was ended.
        if (stored[TOLD] == false) sends.request()
    }

    suspend fun start() = change(on = true)

    suspend fun stop() = change(on = false)

    /** Tells the API the shift's start or end if it has not been told yet: the background sender's part. */
    suspend fun sync(): SendResult =
        telling.withLock {
            val stored = store.data.first()
            if (stored[TOLD] != false) return@withLock SendResult.ALL_SENT
            val on = stored[ON_SHIFT] ?: false

            // Told (or refused for good, so nothing to try again); a change made meanwhile waits for its own telling.
            suspend fun told() = store.edit { if (it[ON_SHIFT] == on) it[TOLD] = true }
            try {
                if (on) api.startShift() else api.stopShift()
                told()
                SendResult.ALL_SENT
            } catch (_: IOException) {
                SendResult.RETRY_LATER
            } catch (e: ApiException) {
                when {
                    e.status == 401 -> SendResult.SIGNED_OUT
                    e.isTemporary -> SendResult.RETRY_LATER
                    else -> SendResult.ALL_SENT.also { told() }
                }
            }
        }

    /** Sends the phone's positions from [source] while [sharing]; returns when it ends. The location service runs it. */
    suspend fun track(source: LocationSource) =
        coroutineScope {
            val sending = launch { source.readings().collect(::report) }
            sharing.first { !it }
            sending.cancel()
        }

    /** Forgets the shift (sign-out, after the API was told). */
    suspend fun clear() {
        store.edit { it.clear() }
        shift.value = false
        lastSent = null
    }

    private suspend fun change(on: Boolean) {
        store.edit {
            it[ON_SHIFT] = on
            it[TOLD] = false
        }
        shift.value = on
        // The background sender tells it in any case, so a call cut short here (the location service
        // stopping, the process ended) is still told; trying now only makes it quicker.
        sends.request()
        sync()
    }

    /** At most one position every [MIN_GAP]; one that cannot go is dropped. */
    private suspend fun report(reading: LocationReading) {
        val now = clock.instant()
        val last = lastSent
        if (last != null && Duration.between(last, now) < MIN_GAP) return
        val sent =
            when (attempt { api.reportLocation(reading) }) {
                Attempt.SENT -> {
                    true
                }

                // The API forgets shifts when it restarts (ADR 4): start it again, once.
                Attempt.NOT_ON_SHIFT -> {
                    attempt { api.startShift() } == Attempt.SENT &&
                        attempt { api.reportLocation(reading) } == Attempt.SENT
                }

                Attempt.FAILED -> {
                    false
                }
            }
        if (sent) lastSent = now
    }

    private enum class Attempt { SENT, NOT_ON_SHIFT, FAILED }

    private suspend fun attempt(call: suspend () -> Unit): Attempt =
        try {
            call()
            Attempt.SENT
        } catch (_: IOException) {
            Attempt.FAILED
        } catch (e: ApiException) {
            if (e.status == 409) Attempt.NOT_ON_SHIFT else Attempt.FAILED
        }

    private companion object {
        val ON_SHIFT = booleanPreferencesKey("on_shift")

        /** Whether the API has been told the shift's last start or end. */
        val TOLD = booleanPreferencesKey("told")
        val MIN_GAP: Duration = Duration.ofSeconds(15)
    }
}
