package com.palovtech.fieldops.ui.common

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.palovtech.fieldops.R
import com.palovtech.fieldops.core.db.ChangeKind
import com.palovtech.fieldops.core.db.NoticeReason
import com.palovtech.fieldops.jobs.Notice

/** A change of the technician's the API refused: what, why, and what was dropped with it. */
@Composable
fun NoticeCard(
    notice: Notice,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Card(
        colors =
            CardDefaults.cardColors(
                containerColor = MaterialTheme.colorScheme.errorContainer,
                contentColor = MaterialTheme.colorScheme.onErrorContainer,
            ),
        modifier = modifier.fillMaxWidth(),
    ) {
        Column(
            Modifier.padding(start = 16.dp, top = 12.dp, end = 8.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text(
                stringResource(R.string.notice_title, changeLabel(notice.change), notice.jobTitle),
                style = MaterialTheme.typography.titleSmall,
            )
            Text(reasonText(notice), style = MaterialTheme.typography.bodyMedium)
            if (notice.alsoDropped > 0) {
                Text(
                    pluralStringResource(R.plurals.notice_also_dropped, notice.alsoDropped, notice.alsoDropped),
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
            TextButton(
                onClick = onDismiss,
                modifier = Modifier.align(Alignment.End),
            ) { Text(stringResource(R.string.dismiss)) }
        }
    }
}

@Composable
private fun changeLabel(change: ChangeKind): String =
    stringResource(
        when (change) {
            ChangeKind.START -> R.string.change_start
            ChangeKind.ARRIVE -> R.string.change_arrive
            ChangeKind.PHOTO -> R.string.change_photo
            ChangeKind.COMPLETE -> R.string.change_complete
        },
    )

@Composable
private fun reasonText(notice: Notice): String =
    when (notice.reason) {
        NoticeReason.CHANGED -> stringResource(R.string.notice_changed)
        NoticeReason.NOT_YOURS -> stringResource(R.string.notice_not_yours)
        NoticeReason.REFUSED -> stringResource(R.string.notice_refused, notice.message.orEmpty())
        NoticeReason.LOST -> stringResource(R.string.notice_lost)
    }
