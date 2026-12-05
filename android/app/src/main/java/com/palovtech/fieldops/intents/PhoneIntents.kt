package com.palovtech.fieldops.intents

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.annotation.StringRes
import androidx.core.net.toUri
import java.util.Locale

/**
 * Hands work to the phone's own apps: its maps app for navigation (the spec: no map inside the
 * app), its dialer for the customer's number, and a viewer for the report PDF.
 */
object PhoneIntents {
    /** The maps app at the site, with the customer's name as the pin's label. */
    fun navigation(
        lat: Double,
        lng: Double,
        label: String,
    ): Intent {
        // Locale.ROOT: a phone set to Bulgarian would otherwise write 42,4251.
        val point = String.format(Locale.ROOT, "%.6f,%.6f", lat, lng)
        // The label ends at ")", and Uri.encode leaves brackets as they are.
        val safeLabel = Uri.encode(label.replace('(', '[').replace(')', ']'))
        return Intent(Intent.ACTION_VIEW, "geo:$point?q=$point($safeLabel)".toUri())
    }

    /** The dialer with the number filled in; the technician presses call (no permission needed). */
    fun dial(phone: String): Intent = Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", phone, null))

    /** A link the phone opens (the report PDF's signed link works without signing in). */
    fun view(url: String): Intent = Intent(Intent.ACTION_VIEW, url.toUri())
}

/** Starts [intent], or says [noApp] when the phone has no app for it. */
fun Context.startOrSay(
    intent: Intent,
    @StringRes noApp: Int,
) {
    try {
        startActivity(intent)
    } catch (_: ActivityNotFoundException) {
        Toast.makeText(this, noApp, Toast.LENGTH_LONG).show()
    }
}
