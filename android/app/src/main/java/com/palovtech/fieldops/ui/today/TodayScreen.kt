package com.palovtech.fieldops.ui.today

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ExitToApp
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.palovtech.fieldops.R
import com.palovtech.fieldops.jobs.JobCard
import com.palovtech.fieldops.jobs.TechnicianDay
import com.palovtech.fieldops.ui.common.Formats
import com.palovtech.fieldops.ui.common.NoticeCard
import com.palovtech.fieldops.ui.common.PendingChip
import com.palovtech.fieldops.ui.common.PriorityChip
import com.palovtech.fieldops.ui.common.StatusChip
import java.time.ZoneId

@Composable
fun TodayScreen(
    onOpenJob: (Long) -> Unit,
    /** A notification said a job was taken back. */
    takenBack: Boolean = false,
    onTakenBackShown: () -> Unit = {},
    header: @Composable () -> Unit = {},
    viewModel: TodayViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    LaunchedEffect(takenBack) {
        if (takenBack) {
            viewModel.showTakenBack()
            onTakenBackShown()
        }
    }
    // Every return to the list sends what is queued and loads the day.
    LifecycleResumeEffect(Unit) {
        viewModel.refresh()
        onPauseOrDispose {}
    }
    val snackbar = remember { SnackbarHostState() }
    val message = state.message?.let { messageText(it) }
    LaunchedEffect(message) {
        if (message != null) {
            snackbar.showSnackbar(message)
            viewModel.messageShown()
        }
    }
    TodayContent(
        state = state,
        snackbar = snackbar,
        onRefresh = viewModel::refresh,
        onOpenJob = onOpenJob,
        onDismissNotice = viewModel::dismissNotice,
        onSignOut = viewModel::signOut,
        header = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                ShiftCard(onShift = state.onShift, onStart = viewModel::startShift, onEnd = viewModel::endShift)
                header()
            }
        },
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TodayContent(
    state: TodayUiState,
    snackbar: SnackbarHostState,
    onRefresh: () -> Unit,
    onOpenJob: (Long) -> Unit,
    onDismissNotice: (Long) -> Unit,
    onSignOut: () -> Unit,
    header: @Composable () -> Unit,
) {
    var confirmSignOut by remember { mutableStateOf(false) }
    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text(stringResource(R.string.today_title))
                        Text(
                            state.userName,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                },
                actions = {
                    IconButton(onClick = { confirmSignOut = true }) {
                        Icon(
                            Icons.AutoMirrored.Filled.ExitToApp,
                            contentDescription = stringResource(R.string.sign_out),
                        )
                    }
                },
            )
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        PullToRefreshBox(
            isRefreshing = state.refreshing,
            onRefresh = onRefresh,
            modifier = Modifier.padding(padding).fillMaxSize(),
        ) {
            val day = state.day
            if (day == null) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            } else {
                LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    item { header() }
                    items(state.notices, key = { "notice-${it.id}" }) { notice ->
                        NoticeCard(notice, onDismiss = { onDismissNotice(notice.id) })
                    }
                    days(day, onOpenJob)
                }
            }
        }
    }
    if (confirmSignOut) {
        SignOutDialog(
            unsent = state.jobsWithUnsentChanges,
            onConfirm = {
                confirmSignOut = false
                onSignOut()
            },
            onCancel = { confirmSignOut = false },
        )
    }
}

private fun LazyListScope.days(
    day: TechnicianDay,
    onOpenJob: (Long) -> Unit,
    zone: ZoneId = ZoneId.systemDefault(),
) {
    if (day.isEmpty) {
        item { Hint(stringResource(R.string.today_empty)) }
        return
    }
    if (day.outstanding.isNotEmpty()) {
        item { SectionTitle(stringResource(R.string.today_outstanding), warning = true) }
        items(day.outstanding, key = { it.id }) { JobCardItem(it, zone, showDay = true, onOpenJob) }
    }
    item { SectionTitle(stringResource(R.string.today_section, Formats.day(day.date))) }
    if (day.today.isEmpty()) item { Hint(stringResource(R.string.today_none)) }
    items(day.today, key = { it.id }) { JobCardItem(it, zone, showDay = false, onOpenJob) }
    day.comingUp.forEach { section ->
        item(key = "day-${section.date}") {
            SectionTitle(
                if (section.date == day.date.plusDays(1)) {
                    stringResource(R.string.today_tomorrow, Formats.day(section.date))
                } else {
                    Formats.day(section.date)
                },
            )
        }
        items(section.jobs, key = { it.id }) { JobCardItem(it, zone, showDay = false, onOpenJob) }
    }
}

@Composable
private fun JobCardItem(
    job: JobCard,
    zone: ZoneId,
    showDay: Boolean,
    onOpenJob: (Long) -> Unit,
) {
    Card(onClick = { onOpenJob(job.id) }, modifier = Modifier.fillMaxWidth()) {
        Row(Modifier.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(Modifier.width(56.dp)) {
                if (showDay) {
                    Text(
                        Formats.day(job.windowStart.atZone(zone).toLocalDate()),
                        style = MaterialTheme.typography.labelSmall,
                    )
                }
                Text(
                    Formats.time(job.windowStart, zone),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    "–" + Formats.time(job.windowEnd, zone),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    job.title,
                    style = MaterialTheme.typography.titleMedium,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    "${job.customerName} · ${job.siteAddress}",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    StatusChip(job.status)
                    PriorityChip(job.priority)
                    if (job.pending) PendingChip()
                    if (job.hasNotice) {
                        Icon(
                            Icons.Filled.Warning,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.error,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun SectionTitle(
    text: String,
    warning: Boolean = false,
) {
    Text(
        text,
        style = MaterialTheme.typography.titleSmall,
        color = if (warning) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary,
        modifier = Modifier.padding(top = 8.dp),
    )
}

@Composable
private fun Hint(text: String) {
    Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
private fun SignOutDialog(
    unsent: Int,
    onConfirm: () -> Unit,
    onCancel: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onCancel,
        title = { Text(stringResource(R.string.sign_out_title)) },
        text = {
            Text(
                if (unsent > 0) {
                    pluralStringResource(R.plurals.sign_out_unsent, unsent, unsent)
                } else {
                    stringResource(R.string.sign_out_safe)
                },
            )
        },
        confirmButton = { TextButton(onClick = onConfirm) { Text(stringResource(R.string.sign_out)) } },
        dismissButton = { TextButton(onClick = onCancel) { Text(stringResource(R.string.cancel)) } },
    )
}

@Composable
private fun messageText(message: TodayMessage): String =
    when (message) {
        TodayMessage.Offline -> stringResource(R.string.today_offline)
        TodayMessage.TakenBack -> stringResource(R.string.today_taken_back)
        is TodayMessage.Failed -> stringResource(R.string.error_failed, message.message)
    }
