package com.palovtech.fieldops.jobs

import com.palovtech.fieldops.core.api.ApiJson
import com.palovtech.fieldops.core.api.JobAction
import com.palovtech.fieldops.core.api.JobStatus
import com.palovtech.fieldops.support.ApiSnapshots
import com.palovtech.fieldops.support.at
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test

/** The app's copy of the technician's workflow against the API's committed api/workflow.json. */
class TechnicianFlowTest {
    private val workflow = ApiSnapshots.workflow

    private data class Transition(
        val from: Set<String>,
        val to: String,
    )

    private val technicianTransitions: Map<String, Transition> =
        workflow
            .at("transitions")
            .jsonObject
            .filterValues { it.at("by").jsonPrimitive.content == "technician" }
            .mapValues { (_, t) ->
                Transition(
                    from =
                        t
                            .at("from")
                            .jsonArray
                            .map { it.jsonPrimitive.content }
                            .toSet(),
                    to = t.at("to").jsonPrimitive.content,
                )
            }

    private fun wire(status: JobStatus) =
        ApiJson.encodeToJsonElement(JobStatus.serializer(), status).jsonPrimitive.content

    private fun wire(action: JobAction) =
        ApiJson.encodeToJsonElement(JobAction.serializer(), action).jsonPrimitive.content

    @Test
    fun `the app knows every status of the workflow`() {
        val statuses = workflow.at("statuses").jsonArray.map { it.jsonPrimitive.content }
        // UNKNOWN stands for a status of a newer API: not one of the workflow's.
        assertEquals(statuses, (JobStatus.entries - JobStatus.UNKNOWN).map(::wire))
    }

    @Test
    fun `the app knows every action a technician takes, and no other`() {
        assertEquals(technicianTransitions.keys, TechnicianAction.entries.map { wire(it.wire) }.toSet())
    }

    @Test
    fun `each action takes a job where the API says, and only from where it allows`() {
        for (action in TechnicianAction.entries) {
            val transition = technicianTransitions.getValue(wire(action.wire))
            for (status in JobStatus.entries) {
                val expected = if (wire(status) in transition.from) transition.to else null
                assertEquals("$action from $status", expected, TechnicianFlow.next(status, action)?.let(::wire))
            }
        }
    }

    @Test
    fun `allowed lists what a technician may do in each status`() {
        for (status in JobStatus.entries) {
            val expected =
                technicianTransitions
                    .filterValues { wire(status) in it.from }
                    .keys
            assertEquals("$status", expected, TechnicianFlow.allowed(status).map { wire(it.wire) }.toSet())
        }
    }

    @Test
    fun `photos and notes are taken in the one status the API takes photos in`() {
        val photos = ApiSnapshots.source("src/modules/photos/photos.ts")
        val check = checkNotNull(Regex("""job\.status !== '(\w+)'""").find(photos)) { "photos.ts has no status check" }
        assertEquals(
            setOf(check.groupValues[1]),
            JobStatus.entries
                .filter(TechnicianFlow::worksOnSite)
                .map(::wire)
                .toSet(),
        )
    }
}
