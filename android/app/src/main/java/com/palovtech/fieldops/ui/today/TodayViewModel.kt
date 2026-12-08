package com.palovtech.fieldops.ui.today

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.palovtech.fieldops.core.auth.AuthRepository
import com.palovtech.fieldops.core.auth.Session
import com.palovtech.fieldops.core.auth.SessionState
import com.palovtech.fieldops.jobs.JobRepository
import com.palovtech.fieldops.jobs.Notice
import com.palovtech.fieldops.jobs.RefreshResult
import com.palovtech.fieldops.jobs.TechnicianDay
import com.palovtech.fieldops.shift.ShiftTracker
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

sealed interface TodayMessage {
    /** The API could not be reached: the saved jobs are shown. */
    data object Offline : TodayMessage

    data class Failed(
        val message: String,
    ) : TodayMessage

    /** A push said a job was taken back (it has already left the list). */
    data object TakenBack : TodayMessage
}

data class TodayUiState(
    val userName: String = "",
    /** Null until the phone's storage has answered. */
    val day: TechnicianDay? = null,
    val notices: List<Notice> = emptyList(),
    val refreshing: Boolean = false,
    val message: TodayMessage? = null,
    /** The technician's shift: their position goes to the dispatcher while it is on. */
    val onShift: Boolean = false,
) {
    /** Jobs with changes the API does not have yet (signing out would lose them). */
    val jobsWithUnsentChanges: Int
        get() {
            val day = day ?: return 0
            return (day.outstanding + day.today + day.comingUp.flatMap { it.jobs }).count { it.pending }
        }
}

@HiltViewModel
class TodayViewModel
    @Inject
    constructor(
        private val jobs: JobRepository,
        private val auth: AuthRepository,
        session: Session,
        private val shift: ShiftTracker,
    ) : ViewModel() {
        private val refreshing = MutableStateFlow(false)
        private val message = MutableStateFlow<TodayMessage?>(null)

        val state: StateFlow<TodayUiState> =
            combine(jobs.observeDay(), jobs.observeNotices(), refreshing, message, session.state) {
                day,
                notices,
                refreshing,
                message,
                session,
                ->
                TodayUiState(
                    userName = if (session is SessionState.SignedIn) session.user.name else "",
                    day = day,
                    notices = notices,
                    refreshing = refreshing,
                    message = message,
                )
            }.combine(shift.onShift) { state, onShift -> state.copy(onShift = onShift) }
                .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), TodayUiState())

        /** Once the app may use the phone's location (the screen asks first). */
        fun startShift() {
            viewModelScope.launch { shift.start() }
        }

        fun endShift() {
            viewModelScope.launch { shift.stop() }
        }

        /** Sends what is queued and loads the day (on resume, and on pull). */
        fun refresh() {
            if (!refreshing.compareAndSet(expect = false, update = true)) return
            viewModelScope.launch {
                val result = jobs.refresh()
                refreshing.value = false
                // A refresh that went fine has nothing to say, and must not hide a message that waits
                // (a job taken back). An expired session shows the login screen on its own.
                when (result) {
                    RefreshResult.Done, RefreshResult.SessionExpired -> Unit
                    RefreshResult.Offline -> message.value = TodayMessage.Offline
                    is RefreshResult.Failed -> message.value = TodayMessage.Failed(result.message)
                }
            }
        }

        fun dismissNotice(id: Long) {
            viewModelScope.launch { jobs.dismissNotice(id) }
        }

        fun showTakenBack() {
            message.value = TodayMessage.TakenBack
        }

        fun messageShown() {
            message.value = null
        }

        fun signOut() {
            viewModelScope.launch { auth.signOut() }
        }
    }
