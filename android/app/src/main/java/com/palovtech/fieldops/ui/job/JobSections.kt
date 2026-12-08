package com.palovtech.fieldops.ui.job

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import com.palovtech.fieldops.R
import com.palovtech.fieldops.core.api.ApiLimits
import com.palovtech.fieldops.core.api.EventDto
import com.palovtech.fieldops.core.api.EventKind
import com.palovtech.fieldops.jobs.JobPhoto
import com.palovtech.fieldops.jobs.JobReport
import com.palovtech.fieldops.jobs.JobScreen
import com.palovtech.fieldops.jobs.TechnicianAction
import com.palovtech.fieldops.ui.common.Formats
import com.palovtech.fieldops.ui.common.PendingChip
import com.palovtech.fieldops.ui.common.PriorityChip
import com.palovtech.fieldops.ui.common.StatusChip
import java.time.ZoneId

// The parts of the job screen. They only draw what they are given; JobScreen wires the actions.

@Composable
internal fun JobHeader(
    job: JobScreen,
    zone: ZoneId,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(job.title, style = MaterialTheme.typography.headlineSmall)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            StatusChip(job.status)
            PriorityChip(job.priority)
            if (job.pendingChanges > 0) PendingChip()
        }
        Text(
            "${Formats.day(
                job.windowStart.atZone(zone).toLocalDate(),
            )} · ${Formats.window(job.windowStart, job.windowEnd, zone)}",
            style = MaterialTheme.typography.titleMedium,
        )
    }
}

/** One button for each step the technician may take now. */
@Composable
internal fun StepButtons(
    allowed: Set<TechnicianAction>,
    actions: JobActions,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        allowed.sortedBy { it.ordinal }.forEach { step ->
            val (label, onClick) =
                when (step) {
                    TechnicianAction.START -> R.string.job_start to actions.onStart
                    TechnicianAction.ARRIVE -> R.string.job_arrive to actions.onArrive
                    TechnicianAction.COMPLETE -> R.string.job_complete to actions.onComplete
                }
            Button(onClick = onClick, modifier = Modifier.fillMaxWidth().height(52.dp)) { Text(stringResource(label)) }
        }
    }
}

@Composable
internal fun SiteCard(
    job: JobScreen,
    onNavigate: () -> Unit,
) {
    SectionCard(stringResource(R.string.job_site)) {
        Text(job.siteAddress, style = MaterialTheme.typography.bodyLarge)
        OutlinedButton(onClick = onNavigate) {
            Icon(Icons.Filled.LocationOn, contentDescription = null, modifier = Modifier.size(18.dp))
            Text(stringResource(R.string.job_navigate), modifier = Modifier.padding(start = 8.dp))
        }
    }
}

@Composable
internal fun CustomerCard(
    job: JobScreen,
    onCall: (String) -> Unit,
) {
    SectionCard(stringResource(R.string.job_customer)) {
        Text(job.customerName, style = MaterialTheme.typography.bodyLarge)
        if (job.customerAddress != job.siteAddress) {
            Text(
                job.customerAddress,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        job.customerPhone?.let { phone ->
            TextButton(onClick = { onCall(phone) }) {
                Icon(
                    Icons.Filled.Call,
                    contentDescription = stringResource(R.string.job_call),
                    modifier = Modifier.size(18.dp),
                )
                Text(phone, modifier = Modifier.padding(start = 8.dp))
            }
        }
    }
}

@Composable
internal fun DetailsCard(description: String) {
    SectionCard(stringResource(R.string.job_details)) {
        Text(description, style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
internal fun NotesField(
    notes: String,
    onChange: (String) -> Unit,
) {
    OutlinedTextField(
        value = notes,
        onValueChange = { if (it.length <= ApiLimits.NOTES_MAX) onChange(it) },
        label = { Text(stringResource(R.string.job_notes)) },
        minLines = 3,
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
internal fun PhotosSection(
    photos: List<JobPhoto>,
    canAdd: Boolean,
    onAddPhoto: () -> Unit,
) {
    SectionCard(stringResource(R.string.job_photos)) {
        if (photos.isNotEmpty()) {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(photos, key = { it.key }) { Thumbnail(it) }
            }
        }
        if (canAdd) {
            OutlinedButton(onClick = onAddPhoto) {
                Icon(Icons.Filled.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                Text(stringResource(R.string.job_add_photo), modifier = Modifier.padding(start = 8.dp))
            }
        }
    }
}

@Composable
private fun Thumbnail(photo: JobPhoto) {
    Box(Modifier.size(104.dp).clip(MaterialTheme.shapes.medium)) {
        AsyncImage(
            model =
                ImageRequest
                    .Builder(LocalContext.current)
                    .data(
                        when (photo) {
                            is JobPhoto.Sent -> photo.url
                            is JobPhoto.Waiting -> photo.file
                        },
                    ).memoryCacheKey(photo.key)
                    .diskCacheKey(photo.key)
                    .build(),
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.size(104.dp),
        )
        if (photo is JobPhoto.Waiting) {
            Surface(
                color = MaterialTheme.colorScheme.surface.copy(alpha = 0.85f),
                modifier = Modifier.align(Alignment.BottomStart),
            ) {
                Text(
                    stringResource(R.string.job_photo_waiting),
                    style = MaterialTheme.typography.labelSmall,
                    modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                )
            }
        }
    }
}

@Composable
internal fun ReportCard(
    job: JobScreen,
    zone: ZoneId,
    onOpen: (String) -> Unit,
) {
    val report: JobReport? = job.report
    SectionCard(stringResource(R.string.job_report)) {
        if (report == null) {
            Text(stringResource(R.string.job_report_waiting), style = MaterialTheme.typography.bodyMedium)
            return@SectionCard
        }
        Text(stringResource(R.string.job_report_signed, report.signerName, Formats.moment(report.completedAt, zone)))
        report.notes?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
        val emailedAt = report.emailedAt
        val emailError = report.emailError
        val status =
            when {
                emailedAt != null -> stringResource(R.string.job_report_emailed, Formats.moment(emailedAt, zone))
                emailError != null -> stringResource(R.string.job_report_email_error, emailError)
                else -> stringResource(R.string.job_report_preparing)
            }
        Text(status, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        report.pdfUrl?.let { url ->
            OutlinedButton(onClick = { onOpen(url) }) { Text(stringResource(R.string.job_report_open)) }
        }
    }
}

@Composable
internal fun HistorySection(
    events: List<EventDto>,
    zone: ZoneId,
) {
    SectionCard(stringResource(R.string.job_history)) {
        events.sortedByDescending { it.createdAt }.forEach { event ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    eventLabel(event.kind),
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.weight(1f),
                )
                Text(
                    stringResource(R.string.event_by, Formats.moment(event.createdAt, zone), event.user.name),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
private fun eventLabel(kind: EventKind): String =
    stringResource(
        when (kind) {
            EventKind.CREATE -> R.string.event_create
            EventKind.ASSIGN -> R.string.event_assign
            EventKind.UNASSIGN -> R.string.event_unassign
            EventKind.START -> R.string.event_start
            EventKind.ARRIVE -> R.string.event_arrive
            EventKind.COMPLETE -> R.string.event_complete
            EventKind.CANCEL -> R.string.event_cancel
            EventKind.UNKNOWN -> R.string.event_unknown
        },
    )

@Composable
private fun SectionCard(
    title: String,
    content: @Composable () -> Unit,
) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary)
            content()
        }
    }
}
