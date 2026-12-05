package com.palovtech.fieldops.ui.complete

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.navigation.toRoute
import com.palovtech.fieldops.core.api.ApiLimits
import com.palovtech.fieldops.jobs.JobChange
import com.palovtech.fieldops.jobs.JobRepository
import com.palovtech.fieldops.jobs.SubmitResult
import com.palovtech.fieldops.ui.CompleteRoute
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import javax.inject.Inject

data class CompleteUiState(
    val jobTitle: String = "",
    val customerName: String = "",
    /** The job's saved notes draft (shown until the technician types here). */
    val draftNotes: String = "",
    val signed: Boolean = false,
    val sending: Boolean = false,
    /** Set once the completion was submitted; anything but NOT_ALLOWED closes the screen. */
    val result: SubmitResult? = null,
)

/**
 * Completing a job: the work notes, who signs, and the customer's signature. The two text fields
 * are Compose state, not flows, so they get their keystrokes back in the same frame.
 */
@HiltViewModel
class CompleteViewModel
    @Inject
    constructor(
        savedStateHandle: SavedStateHandle,
        private val jobs: JobRepository,
    ) : ViewModel() {
        private val jobId = savedStateHandle.toRoute<CompleteRoute>().jobId

        private data class Progress(
            val sending: Boolean = false,
            val result: SubmitResult? = null,
        )

        private val progress = MutableStateFlow(Progress())
        private val notesToSave = MutableStateFlow<String?>(null)

        val signature = SignatureState()

        var signerName by mutableStateOf("")
            private set

        /** Null until typed: the job's draft is shown until then. */
        var typedNotes by mutableStateOf<String?>(null)
            private set

        val nameTooLong: Boolean get() = signerName.length > ApiLimits.SIGNER_NAME_MAX

        val state: StateFlow<CompleteUiState> =
            combine(jobs.observeJob(jobId), progress, signature.strokes) { job, progress, strokes ->
                CompleteUiState(
                    jobTitle = job?.title.orEmpty(),
                    customerName = job?.customerName.orEmpty(),
                    draftNotes = job?.notes.orEmpty(),
                    signed = !isBlank(strokes),
                    sending = progress.sending,
                    result = progress.result,
                )
            }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), CompleteUiState())

        init {
            // The notes stay the job's draft until the completion takes them.
            viewModelScope.launch { notesToSave.filterNotNull().collect { jobs.saveNotes(jobId, it) } }
        }

        /** The notes to show and send: as typed, or the job's draft. */
        fun notes(state: CompleteUiState): String = typedNotes ?: state.draftNotes

        fun canSubmit(state: CompleteUiState): Boolean =
            signerName.isNotBlank() && !nameTooLong && state.signed && !state.sending

        fun onSignerNameChange(name: String) {
            signerName = name
        }

        fun onNotesChange(text: String) {
            if (text.length > ApiLimits.NOTES_MAX) return
            typedNotes = text
            notesToSave.value = text
        }

        fun submit() {
            val current = state.value
            if (!canSubmit(current)) return
            val notes = notes(current)
            val name = signerName.trim()
            progress.update { it.copy(sending = true) }
            viewModelScope.launch {
                val png = withContext(Dispatchers.Default) { SignaturePng.render(signature.strokes.value) }
                val result = jobs.submit(jobId, JobChange.Complete(name, notes, png))
                progress.update { it.copy(sending = false, result = result) }
            }
        }
    }
