package com.palovtech.fieldops.ui.job

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.navigation.toRoute
import com.palovtech.fieldops.jobs.JobChange
import com.palovtech.fieldops.jobs.JobRepository
import com.palovtech.fieldops.jobs.JobScreen
import com.palovtech.fieldops.jobs.RefreshResult
import com.palovtech.fieldops.jobs.SubmitResult
import com.palovtech.fieldops.shift.ShiftTracker
import com.palovtech.fieldops.ui.JobRoute
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.io.File
import java.time.Instant
import javax.inject.Inject

sealed interface JobMessage {
    data object Offline : JobMessage

    data class Failed(
        val message: String,
    ) : JobMessage
}

sealed interface JobEffect {
    /** Open the phone's maps app at the job's site. */
    data class Navigate(
        val lat: Double,
        val lng: Double,
        val label: String,
    ) : JobEffect
}

data class JobUiState(
    val job: JobScreen? = null,
    val refreshing: Boolean = false,
    /** The job is not on the phone and the API does not have it for this technician. */
    val missing: Boolean = false,
    /** The job's saved notes draft (the screen shows [JobViewModel.typedNotes] once typing starts). */
    val notes: String = "",
    val message: JobMessage? = null,
    /** On the way while off shift: the shift is offered, then the navigation opens (shift or not). */
    val shiftOffer: JobEffect.Navigate? = null,
)

@HiltViewModel
class JobViewModel
    @Inject
    constructor(
        savedStateHandle: SavedStateHandle,
        private val jobs: JobRepository,
        private val shift: ShiftTracker,
    ) : ViewModel() {
        private val jobId = savedStateHandle.toRoute<JobRoute>().id
        private val refreshing = MutableStateFlow(false)

        /** Set once a refresh has answered, so an empty answer from storage means the job is gone. */
        private val loadedOnce = MutableStateFlow(false)
        private val message = MutableStateFlow<JobMessage?>(null)
        private val shiftOffer = MutableStateFlow<JobEffect.Navigate?>(null)

        /**
         * The notes as typed, null until typing starts (the saved draft is shown until then). Compose
         * state, not a flow: a text field must get its own keystrokes back in the same frame.
         */
        var typedNotes by mutableStateOf<String?>(null)
            private set

        /** Typed notes waiting to be saved as the draft; the newest text wins. */
        private val notesToSave = MutableStateFlow<String?>(null)
        private val effectChannel = Channel<JobEffect>(Channel.BUFFERED)

        val effects: Flow<JobEffect> = effectChannel.receiveAsFlow()

        val state: StateFlow<JobUiState> =
            combine(jobs.observeJob(jobId), refreshing, loadedOnce, message, shiftOffer) {
                job,
                refreshing,
                loadedOnce,
                message,
                shiftOffer,
                ->
                JobUiState(
                    job = job,
                    refreshing = refreshing,
                    missing = job == null && loadedOnce && !refreshing,
                    notes = job?.notes.orEmpty(),
                    message = message,
                    shiftOffer = shiftOffer,
                )
            }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), JobUiState(refreshing = true))

        init {
            refresh()
            viewModelScope.launch { notesToSave.filterNotNull().collect { jobs.saveNotes(jobId, it) } }
        }

        /** Loads the job with its history, photos and report (their links expire, so on every open). */
        fun refresh() {
            if (!refreshing.compareAndSet(expect = false, update = true)) return
            viewModelScope.launch {
                val result = jobs.refresh(jobId)
                loadedOnce.value = true
                refreshing.value = false
                // A refresh that went fine has nothing to say, and must not hide a message that waits.
                when (result) {
                    RefreshResult.Done, RefreshResult.SessionExpired -> Unit
                    RefreshResult.Offline -> message.value = JobMessage.Offline
                    is RefreshResult.Failed -> message.value = JobMessage.Failed(result.message)
                }
            }
        }

        /** On the way: the status changes and the phone's maps app opens at the site. */
        fun start() {
            val job = state.value.job ?: return
            viewModelScope.launch {
                if (submit(JobChange.Start) == SubmitResult.QUEUED) {
                    val toSite = JobEffect.Navigate(job.siteLat, job.siteLng, job.customerName)
                    // The spec's story: on the way, the dispatcher sees the technician move.
                    if (shift.onShift.value) effectChannel.send(toSite) else shiftOffer.value = toSite
                }
            }
        }

        /**
         * The technician took the offer, and the app may use the phone's location. The navigation
         * opens once the shift is on, so the location service starts before the maps app covers
         * the screen; telling the API goes on behind it.
         */
        fun acceptShift() {
            val toSite = shiftOffer.value ?: return
            shiftOffer.value = null
            viewModelScope.launch {
                launch { shift.start() }
                shift.onShift.first { it }
                effectChannel.send(toSite)
            }
        }

        fun declineShift() {
            val toSite = shiftOffer.value ?: return
            shiftOffer.value = null
            viewModelScope.launch { effectChannel.send(toSite) }
        }

        fun arrive() {
            viewModelScope.launch { submit(JobChange.Arrive) }
        }

        fun onNotesChange(text: String) {
            typedNotes = text
            notesToSave.value = text
        }

        /** Adds the photo the camera saved at [path]. */
        fun addPhoto(path: String) {
            val file = File(path)
            // The camera has just written it: its time is when the photo was taken.
            viewModelScope.launch { submit(JobChange.AddPhoto(file, Instant.ofEpochMilli(file.lastModified()))) }
        }

        fun dismissNotice(id: Long) {
            viewModelScope.launch { jobs.dismissNotice(id) }
        }

        fun messageShown() {
            message.value = null
        }

        /** The job shows a change waiting until it is sent; a refused one gets a notice on the job. */
        private suspend fun submit(change: JobChange): SubmitResult = jobs.submit(jobId, change)
    }
