package com.palovtech.fieldops.intents

import android.content.Intent
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.util.Locale

@RunWith(RobolectricTestRunner::class)
class PhoneIntentsTest {
    private val original = Locale.getDefault()

    @After
    fun restoreLocale() = Locale.setDefault(original)

    @Test
    fun `navigation opens the maps app at the site with the customer as the label`() {
        val intent = PhoneIntents.navigation(42.4251, 25.6343, "Hotel Vereya")
        assertEquals(Intent.ACTION_VIEW, intent.action)
        assertEquals("geo:42.425100,25.634300?q=42.425100,25.634300(Hotel%20Vereya)", intent.data.toString())
    }

    @Test
    fun `a Bulgarian name is encoded and its brackets cannot end the label early`() {
        val uri = PhoneIntents.navigation(42.4251, 25.6343, "Хотел (Верея)").data.toString()
        assertEquals(
            "geo:42.425100,25.634300?q=42.425100,25.634300(%D0%A5%D0%BE%D1%82%D0%B5%D0%BB%20%5B%D0%92%D0%B5%D1%80%D0%B5%D1%8F%5D)",
            uri,
        )
    }

    @Test
    fun `coordinates keep their decimal point on a phone set to Bulgarian`() {
        Locale.setDefault(Locale.forLanguageTag("bg-BG"))
        val uri = PhoneIntents.navigation(42.4251, 25.6343, "A").data.toString()
        assertEquals("geo:42.425100,25.634300?q=42.425100,25.634300(A)", uri)
    }

    @Test
    fun `the dialer gets the customer's number as it is written`() {
        val intent = PhoneIntents.dial("+359 42 600 100")
        assertEquals(Intent.ACTION_DIAL, intent.action)
        assertEquals("tel", intent.data?.scheme)
        assertEquals("+359 42 600 100", intent.data?.schemeSpecificPart)
    }

    @Test
    fun `a report link opens in the phone's viewer`() {
        val intent = PhoneIntents.view("http://10.0.2.2:3200/api/files/reports/7/r.pdf?exp=1&sig=a")
        assertEquals(Intent.ACTION_VIEW, intent.action)
        assertEquals("http://10.0.2.2:3200/api/files/reports/7/r.pdf?exp=1&sig=a", intent.data.toString())
    }
}
