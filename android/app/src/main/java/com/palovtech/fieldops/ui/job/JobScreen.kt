package com.palovtech.fieldops.ui.job

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.palovtech.fieldops.R
import com.palovtech.fieldops.core.api.JobStatus
import com.palovtech.fieldops.intents.PhoneIntents
import com.palovtech.fieldops.intents.startOrSay
import com.palovtech.fieldops.ui.common.NoticeCard
import com.palovtech.fieldops.ui.shift.rememberShiftStart
import java.time.ZoneId

/** What the job screen can ask for; the stateful JobScreen fills them in. */
data class JobActions(
    val onBack: () -> Unit = {},
    val onRefresh: () -> Unit = {},
    val onStart: () -> Unit = {},
    val onArrive: () -> Unit = {},
    val onComplete: () -> Unit = {},
    val onAddPhoto: () -> Unit = {},
    val onNavigate: () -> Unit = {},
    val onCall: (String) -> Unit = {},
    val onOpenReport: (String) -> Unit = {},
    val onNotesChange: (String) -> Unit = {},
    val onDismissNotice: (Long) -> Unit = {},
)

@Composable
fun JobScreen(
    onBack: () -> Unit,
    onComplete: () -> Unit,
    onAddPhoto: () -> Unit,
    /** The path of a photo the camera screen just saved for this job, if any. */
    capturedPhoto: String? = null,
    onCapturedPhotoTaken: () -> Unit = {},
    viewModel: JobViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    LaunchedEffect(capturedPhoto) {
        if (capturedPhoto != null) {
            viewModel.addPhoto(capturedPhoto)
            onCapturedPhotoTaken()
        }
    }
    LaunchedEffect(viewModel) {
        viewModel.effects.collect { to ->
            when (to) {
                is JobEffect.Navigate -> {
                    context.startOrSay(
                        PhoneIntents.navigation(to.lat, to.lng, to.label),
                        R.string.no_maps_app,
                    )
                }
            }
        }
    }
    // On the way while off shift: the shift is offered first; the navigation opens either way.
    val shiftStart = rememberShiftStart(onAllowed = viewModel::acceptShift, onRefused = viewModel::declineShift)
    if (state.shiftOffer != null) {
        AlertDialog(
            onDismissRequest = viewModel::declineShift,
            title = { Text(stringResource(R.string.shift_offer_title)) },
            text = { Text(stringResource(R.string.shift_offer_body)) },
            confirmButton = { TextButton(onClick = shiftStart.request) { Text(stringResource(R.string.shift_start)) } },
            dismissButton = {
                TextButton(
                    onClick = viewModel::declineShift,
                ) { Text(stringResource(R.string.shift_offer_later)) }
            },
        )
    }
    val snackbar = remember { SnackbarHostState() }
    val message =
        when (val m = state.message) {
            JobMessage.Offline -> stringResource(R.string.job_offline)
            is JobMessage.Failed -> stringResource(R.string.error_failed, m.message)
            null -> null
        }
    LaunchedEffect(message) {
        if (message != null) {
            snackbar.showSnackbar(message)
            viewModel.messageShown()
        }
    }
    JobContent(
        state = state.copy(notes = viewModel.typedNotes ?: state.notes),
        snackbar = snackbar,
        actions =
            JobActions(
                onBack = onBack,
                onRefresh = viewModel::refresh,
                onStart = viewModel::start,
                onArrive = viewModel::arrive,
                onComplete = onComplete,
                onAddPhoto = onAddPhoto,
                onNavigate = {
                    state.job?.let {
                        context.startOrSay(
                            PhoneIntents.navigation(it.siteLat, it.siteLng, it.customerName),
                            R.string.no_maps_app,
                        )
                    }
                },
                onCall = { context.startOrSay(PhoneIntents.dial(it), R.string.no_dialer) },
                onOpenReport = { context.startOrSay(PhoneIntents.view(it), R.string.no_viewer) },
                onNotesChange = viewModel::onNotesChange,
                onDismissNotice = viewModel::dismissNotice,
            ),
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun JobContent(
    state: JobUiState,
    actions: JobActions,
    snackbar: SnackbarHostState = remember { SnackbarHostState() },
    zone: ZoneId = ZoneId.systemDefault(),
) {
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.job_title)) },
                navigationIcon = {
                    IconButton(onClick = actions.onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.back))
                    }
                },
                actions = {
                    IconButton(onClick = actions.onRefresh) {
                        Icon(Icons.Filled.Refresh, contentDescription = stringResource(R.string.refresh))
                    }
                },
            )
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        val job = state.job
        Box(Modifier.padding(padding).fillMaxSize()) {
            when {
                job != null -> {
                    PullToRefreshBox(isRefreshing = state.refreshing, onRefresh = actions.onRefresh) {
                        LazyColumn(
                            contentPadding = PaddingValues(16.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                            modifier = Modifier.testTag("job-list"),
                        ) {
                            items(job.notices, key = { "notice-${it.id}" }) { notice ->
                                NoticeCard(notice, onDismiss = { actions.onDismissNotice(notice.id) })
                            }
                            item { JobHeader(job, zone) }
                            item { StepButtons(job.allowed, actions) }
                            item { SiteCard(job, actions.onNavigate) }
                            item { CustomerCard(job, actions.onCall) }
                            job.description?.let { item { DetailsCard(it) } }
                            if (job.onSite) item { NotesField(state.notes, actions.onNotesChange) }
                            if (job.onSite || job.photos.isNotEmpty()) {
                                item { PhotosSection(job.photos, job.onSite, actions.onAddPhoto) }
                            }
                            if (job.status == JobStatus.DONE) item { ReportCard(job, zone, actions.onOpenReport) }
                            if (job.events.isNotEmpty()) item { HistorySection(job.events, zone) }
                        }
                    }
                }

                state.missing -> {
                    Missing(actions.onBack)
                }

                else -> {
                    CircularProgressIndicator(Modifier.align(Alignment.Center))
                }
            }
        }
    }
}

@Composable
private fun Missing(onBack: () -> Unit) {
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(stringResource(R.string.job_missing), style = MaterialTheme.typography.bodyLarge)
        OutlinedButton(
            onClick = onBack,
            modifier = Modifier.padding(top = 16.dp),
        ) { Text(stringResource(R.string.back)) }
    }
}
