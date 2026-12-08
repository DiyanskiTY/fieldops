package com.palovtech.fieldops.ui.common

import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.palovtech.fieldops.R
import com.palovtech.fieldops.core.api.JobStatus
import com.palovtech.fieldops.core.api.Priority

/** The dashboard's status colours (web/src/app/shared/job-labels.ts), so both apps read the same. */
fun statusColor(status: JobStatus): Color =
    when (status) {
        JobStatus.NEW -> Color(0xFF64748B)
        JobStatus.ASSIGNED -> Color(0xFF2563EB)
        JobStatus.EN_ROUTE -> Color(0xFFD97706)
        JobStatus.IN_PROGRESS -> Color(0xFF7C3AED)
        JobStatus.DONE -> Color(0xFF16A34A)
        JobStatus.CANCELLED -> Color(0xFFDC2626)
        JobStatus.UNKNOWN -> Color(0xFF64748B)
    }

@Composable
fun statusLabel(status: JobStatus): String =
    stringResource(
        when (status) {
            JobStatus.NEW -> R.string.status_new
            JobStatus.ASSIGNED -> R.string.status_assigned
            JobStatus.EN_ROUTE -> R.string.status_en_route
            JobStatus.IN_PROGRESS -> R.string.status_in_progress
            JobStatus.DONE -> R.string.status_done
            JobStatus.CANCELLED -> R.string.status_cancelled
            JobStatus.UNKNOWN -> R.string.status_unknown
        },
    )

@Composable
fun StatusChip(status: JobStatus) = Chip(statusLabel(status), statusColor(status))

/** Shown for high and urgent jobs only: normal is the default and needs no label. */
@Composable
fun PriorityChip(priority: Priority) {
    when (priority) {
        Priority.HIGH -> Chip(stringResource(R.string.priority_high), Color(0xFFD97706))
        Priority.URGENT -> Chip(stringResource(R.string.priority_urgent), Color(0xFFDC2626))
        Priority.LOW, Priority.NORMAL, Priority.UNKNOWN -> Unit
    }
}

@Composable
fun PendingChip() = Chip(stringResource(R.string.pending), MaterialTheme.colorScheme.onSurfaceVariant)

@Composable
private fun Chip(
    text: String,
    color: Color,
) {
    Surface(shape = MaterialTheme.shapes.small, color = color.copy(alpha = 0.14f), contentColor = color) {
        Text(
            text,
            style = MaterialTheme.typography.labelMedium,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
        )
    }
}
