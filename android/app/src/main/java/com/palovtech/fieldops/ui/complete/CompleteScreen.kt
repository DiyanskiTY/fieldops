package com.palovtech.fieldops.ui.complete

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.palovtech.fieldops.R
import com.palovtech.fieldops.core.api.ApiLimits
import com.palovtech.fieldops.jobs.SubmitResult

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CompleteScreen(
    onDone: () -> Unit,
    onBack: () -> Unit,
    viewModel: CompleteViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    // Sent, saved for later or refused (a notice then explains it on the job): the job screen shows which.
    LaunchedEffect(state.result) {
        val result = state.result
        if (result != null && result != SubmitResult.NOT_ALLOWED) onDone()
    }
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.complete_title)) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.back))
                    }
                },
            )
        },
    ) { padding ->
        Column(
            Modifier
                .padding(padding)
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(state.jobTitle, style = MaterialTheme.typography.titleLarge)
            Text(
                state.customerName,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            OutlinedTextField(
                value = viewModel.notes(state),
                onValueChange = viewModel::onNotesChange,
                label = { Text(stringResource(R.string.job_notes)) },
                minLines = 3,
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = viewModel.signerName,
                onValueChange = viewModel::onSignerNameChange,
                label = { Text(stringResource(R.string.complete_signer)) },
                placeholder = { Text(stringResource(R.string.complete_signer_hint)) },
                singleLine = true,
                isError = viewModel.nameTooLong,
                supportingText =
                    if (viewModel.nameTooLong) {
                        {
                            Text(
                                pluralStringResource(
                                    R.plurals.complete_signer_too_long,
                                    ApiLimits.SIGNER_NAME_MAX,
                                    ApiLimits.SIGNER_NAME_MAX,
                                ),
                            )
                        }
                    } else {
                        null
                    },
                keyboardOptions =
                    KeyboardOptions(
                        capitalization = KeyboardCapitalization.Words,
                        imeAction = ImeAction.Done,
                    ),
                modifier = Modifier.fillMaxWidth(),
            )
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    stringResource(R.string.complete_signature),
                    style = MaterialTheme.typography.titleSmall,
                    modifier = Modifier.weight(1f),
                )
                TextButton(onClick = viewModel.signature::clear, enabled = state.signed) {
                    Text(stringResource(R.string.complete_clear))
                }
            }
            SignaturePad(viewModel.signature, showHint = !state.signed)
            if (state.result == SubmitResult.NOT_ALLOWED) {
                Text(stringResource(R.string.complete_not_allowed), color = MaterialTheme.colorScheme.error)
            }
            Button(
                onClick = viewModel::submit,
                enabled = viewModel.canSubmit(state),
                modifier = Modifier.fillMaxWidth().height(52.dp),
            ) {
                if (state.sending) {
                    CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                } else {
                    Text(stringResource(R.string.complete_submit))
                }
            }
        }
    }
}

/** Paper the customer signs with a finger: black ink on white in either theme, like the PDF. */
@Composable
private fun SignaturePad(
    signature: SignatureState,
    showHint: Boolean,
) {
    val strokes by signature.strokes.collectAsStateWithLifecycle()
    Box(
        Modifier
            .fillMaxWidth()
            .height(220.dp)
            .clip(MaterialTheme.shapes.medium)
            .border(1.dp, MaterialTheme.colorScheme.outline, MaterialTheme.shapes.medium),
    ) {
        Canvas(
            Modifier
                .fillMaxSize()
                .pointerInput(signature) {
                    detectDragGestures(
                        onDragStart = { signature.begin(it) },
                        onDrag = { change, _ ->
                            change.consume()
                            signature.extend(change.position)
                        },
                    )
                },
        ) {
            drawRect(Color.White)
            val ink = Stroke(width = 3.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round)
            strokes.filter { it.size > 1 }.forEach { line -> drawPath(line.toPath(), Color.Black, style = ink) }
        }
        if (showHint) {
            Text(
                stringResource(R.string.complete_sign_here),
                color = Color.Gray,
                style = MaterialTheme.typography.bodyLarge,
                modifier = Modifier.align(Alignment.Center),
            )
        }
    }
}

private fun List<Offset>.toPath(): Path =
    Path().apply {
        moveTo(first().x, first().y)
        drop(1).forEach { lineTo(it.x, it.y) }
    }
