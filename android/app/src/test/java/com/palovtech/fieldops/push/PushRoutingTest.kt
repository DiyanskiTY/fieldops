package com.palovtech.fieldops.push

import android.content.Intent
import com.palovtech.fieldops.support.ApiSnapshots
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class PushRoutingTest {
    private fun tapped(
        type: String,
        jobId: String,
    ): Intent = Intent().putExtra(PushRouting.TYPE, type).putExtra(PushRouting.JOB_ID, jobId)

    @Test
    fun `a tapped notification's intent is routed`() {
        assertEquals(PushRoute.OpenJob(7), PushRouting.route(tapped("job.assigned", "7")))
        assertNull("the launcher's intent", PushRouting.route(Intent(Intent.ACTION_MAIN)))
    }

    @Test
    fun `the app opened again from recent apps does not follow the old notification again`() {
        val reopened = tapped("job.removed", "7").addFlags(Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY)
        assertNull(PushRouting.route(reopened))
    }

    @Test
    fun `a new, changed or cancelled job opens that job`() {
        assertEquals(PushRoute.OpenJob(7), PushRouting.route("job.assigned", "7"))
        assertEquals(PushRoute.OpenJob(7), PushRouting.route("job.changed", "7"))
        assertEquals(PushRoute.OpenJob(7), PushRouting.route("job.cancelled", "7"))
    }

    @Test
    fun `a job taken back opens the list and says so`() {
        assertEquals(PushRoute.OpenToday(takenBack = true), PushRouting.route("job.removed", "7"))
    }

    @Test
    fun `anything the app does not understand opens the list`() {
        assertEquals(PushRoute.OpenToday(takenBack = false), PushRouting.route("job.moved", "7"))
        assertEquals(PushRoute.OpenToday(takenBack = false), PushRouting.route("job.assigned", null))
        assertEquals(PushRoute.OpenToday(takenBack = false), PushRouting.route("job.assigned", "seven"))
        assertEquals(PushRoute.OpenToday(takenBack = false), PushRouting.route("job.assigned", "0"))
    }

    @Test
    fun `an ordinary start is not a notification`() {
        assertNull(PushRouting.route(null, null))
    }

    @Test
    fun `the app knows every push type the API sends`() {
        val rules = ApiSnapshots.source("src/modules/push/push-rules.ts")
        val list = checkNotNull(Regex("""PUSH_TYPES = \[([^\]]*)\] as const""").find(rules)) { "PUSH_TYPES not found" }
        val types = Regex("""'([^']+)'""").findAll(list.groupValues[1]).map { it.groupValues[1] }.toSet()
        assertEquals(types, PushRouting.TYPES)
    }

    @Test
    fun `the app reads whom a push is for and what it says, as the API's sender writes them`() {
        val sender = ApiSnapshots.source("src/modules/push/push-sender.ts")
        val data =
            checkNotNull(
                Regex("""data: \{([^}]*)\}""").find(sender),
            ) { "the push data not found" }.groupValues[1]
        for (key in listOf(PushRouting.USER_ID, PushRouting.TITLE, PushRouting.BODY)) {
            assertTrue("push-sender.ts sends $key", Regex("""\b$key\b""").containsMatchIn(data))
        }
    }
}
