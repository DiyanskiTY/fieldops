package com.palovtech.fieldops.shift

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Looper
import androidx.core.content.ContextCompat
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.palovtech.fieldops.core.api.LocationReading
import com.palovtech.fieldops.push.notificationsAllowed
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.emptyFlow

/**
 * The phone's position from Google Play services' fused location provider: every 30 seconds while
 * collected, as precise as the technician allowed (precise or approximate).
 */
class FusedLocationSource(
    private val context: Context,
) : LocationSource {
    private val client = LocationServices.getFusedLocationProviderClient(context)

    override fun readings(): Flow<LocationReading> {
        // Shifts start only after the technician allowed location; it can be taken back in settings.
        if (!locationAllowed(context)) return emptyFlow()
        return callbackFlow {
            val callback =
                object : LocationCallback() {
                    override fun onLocationResult(result: LocationResult) {
                        result.lastLocation?.let { location ->
                            val accuracy = location.accuracy.toDouble().takeIf { location.hasAccuracy() }
                            trySend(LocationReading(location.latitude, location.longitude, accuracy))
                        }
                    }
                }
            val request =
                LocationRequest
                    .Builder(Priority.PRIORITY_HIGH_ACCURACY, INTERVAL_MS)
                    .setMinUpdateIntervalMillis(INTERVAL_MS / 2)
                    .build()
            try {
                client.requestLocationUpdates(request, callback, Looper.getMainLooper())
            } catch (_: SecurityException) {
                close()
            }
            awaitClose { client.removeLocationUpdates(callback) }
        }
    }

    private companion object {
        const val INTERVAL_MS = 30_000L
    }
}

/**
 * Whether a shift may run: the app may use the phone's location, and may show the "On shift"
 * notification that says so the whole time (Android 13+ hides it otherwise).
 */
fun shiftAllowed(context: Context): Boolean = locationAllowed(context) && notificationsAllowed(context)

/** Whether the technician let the app know where the phone is (precise or approximate). */
fun locationAllowed(context: Context): Boolean =
    listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION).any {
        ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED
    }
