package com.palovtech.fieldops.ui.today

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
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
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.palovtech.fieldops.R
import com.palovtech.fieldops.shift.shiftAllowed
import com.palovtech.fieldops.ui.shift.rememberShiftStart

/**
 * The technician's shift at the top of the list: start it (location and notifications are asked
 * for first) or end it. On shift without them (taken back in the phone's settings), nothing is
 * shared until they are allowed again: the card says so.
 */
@Composable
fun ShiftCard(
    onShift: Boolean,
    onStart: () -> Unit,
    onEnd: () -> Unit,
) {
    val context = LocalContext.current
    var allowed by remember { mutableStateOf(shiftAllowed(context)) }
    // Back from the permission dialog or the phone's settings.
    LifecycleResumeEffect(Unit) {
        allowed = shiftAllowed(context)
        onPauseOrDispose {}
    }
    val start =
        rememberShiftStart(onAllowed = {
            allowed = true
            onStart()
        })
    val paused = onShift && !allowed
    val colors = MaterialTheme.colorScheme
    val openSettings = {
        context.startActivity(
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)),
        )
    }
    Card(
        colors =
            CardDefaults.cardColors(
                containerColor = if (onShift) colors.secondaryContainer else colors.surfaceVariant,
            ),
        modifier = Modifier.fillMaxWidth().testTag("shift-card"),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                stringResource(if (onShift) R.string.shift_on_title else R.string.shift_off_title),
                style = MaterialTheme.typography.titleSmall,
            )
            Text(
                stringResource(
                    when {
                        paused -> R.string.shift_paused_body
                        onShift -> R.string.shift_on_body
                        start.refused -> R.string.shift_refused_body
                        else -> R.string.shift_off_body
                    },
                ),
                style = MaterialTheme.typography.bodyMedium,
            )
            Row(Modifier.align(Alignment.End), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (onShift) OutlinedButton(onClick = onEnd) { Text(stringResource(R.string.shift_end)) }
                if (start.refused && (paused || !onShift)) {
                    TextButton(onClick = openSettings) { Text(stringResource(R.string.shift_settings)) }
                }
                when {
                    paused -> Button(onClick = start.request) { Text(stringResource(R.string.shift_allow)) }
                    !onShift -> Button(onClick = start.request) { Text(stringResource(R.string.shift_start)) }
                }
            }
        }
    }
}
