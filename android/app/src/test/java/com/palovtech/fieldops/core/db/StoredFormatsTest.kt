package com.palovtech.fieldops.core.db

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.Instant

/**
 * What phones already store must still read after an app update (ADR 9). Queued changes are the
 * technician's unsent work: their stored form is pinned here, so a change to it fails this test
 * instead of failing on a phone. Job extras are only a copy of the API's: one that no longer
 * reads is loaded again.
 */
class StoredFormatsTest {
    private val converters = Converters()

    @Test
    fun `queued changes stored by earlier versions still read, and are written the same way`() {
        val signature = "/data/files/signatures/s1.png"
        val stored =
            mapOf(
                """{"type":"start"}""" to QueuedChange.Start,
                """{"type":"arrive"}""" to QueuedChange.Arrive,
                """{"type":"photo","path":"/data/files/photos/p1.jpg","takenAt":"2026-12-04T08:10:00Z"}""" to
                    QueuedChange.Photo("/data/files/photos/p1.jpg", Instant.parse("2026-12-04T08:10:00Z")),
                """{"type":"complete","signerName":"Ivan Petrov","notes":"Replaced the filter.",""" +
                    """"signaturePath":"$signature"}""" to
                    QueuedChange.Complete("Ivan Petrov", "Replaced the filter.", signature),
                """{"type":"complete","signerName":"Ivan Petrov","notes":null,"signaturePath":"$signature"}""" to
                    QueuedChange.Complete("Ivan Petrov", null, signature),
            )
        stored.forEach { (text, change) ->
            assertEquals(text, change, converters.textToChange(text))
            assertEquals(text, converters.changeToText(change))
        }
    }

    @Test
    fun `job extras that no longer read count as not loaded`() {
        // As if an update had added a field the stored copy lacks ("report" here).
        assertNull(converters.textToExtras("""{"events":[],"photos":[]}"""))
        assertNull(converters.textToExtras("not json"))
        assertEquals(
            JobExtras(emptyList(), emptyList(), null),
            converters.textToExtras("""{"events":[],"photos":[],"report":null}"""),
        )
    }
}
