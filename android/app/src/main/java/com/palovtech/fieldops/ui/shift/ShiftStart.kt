package com.palovtech.fieldops.ui.shift

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import com.palovtech.fieldops.shift.shiftAllowed

/**
 * Starting a shift from a screen: the phone asks the technician first, when needed, for location
 * and (Android 13+) for notifications, as the shift's notification must show the whole time.
 */
@Stable
class ShiftStart(
    /** Starts the shift, asking first for what the app may not do yet. */
    val request: () -> Unit,
    /** The technician said no: the shift stays off until they allow both (in the phone's settings, once refused twice). */
    val refused: Boolean,
)

@Composable
fun rememberShiftStart(
    onAllowed: () -> Unit,
    onRefused: () -> Unit = {},
): ShiftStart {
    val context = LocalContext.current
    var refused by rememberSaveable { mutableStateOf(false) }
    val ask =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            // Approximate location is enough: the dispatcher sees the street, if not the door.
            refused = !shiftAllowed(context)
            if (refused) onRefused() else onAllowed()
        }
    return ShiftStart(
        request = { if (shiftAllowed(context)) onAllowed() else ask.launch(SHIFT_PERMISSIONS) },
        refused = refused,
    )
}

private val SHIFT_PERMISSIONS: Array<String> =
    listOfNotNull(
        Manifest.permission.ACCESS_FINE_LOCATION,
        Manifest.permission.ACCESS_COARSE_LOCATION,
        Manifest.permission.POST_NOTIFICATIONS.takeIf { Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU },
    ).toTypedArray()
