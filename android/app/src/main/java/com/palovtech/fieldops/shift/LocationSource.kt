package com.palovtech.fieldops.shift

import com.palovtech.fieldops.core.api.LocationReading
import kotlinx.coroutines.flow.Flow

/** Where the phone is, while collected: the phone's location service in the app, a fake in tests. */
fun interface LocationSource {
    fun readings(): Flow<LocationReading>
}
