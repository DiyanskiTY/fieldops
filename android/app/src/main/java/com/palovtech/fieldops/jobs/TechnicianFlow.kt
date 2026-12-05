package com.palovtech.fieldops.jobs

import com.palovtech.fieldops.core.api.JobAction
import com.palovtech.fieldops.core.api.JobStatus

/** What a technician does with their job, and the one status each action is allowed from. */
enum class TechnicianAction(
    val wire: JobAction,
    val from: JobStatus,
    val to: JobStatus,
) {
    START(JobAction.START, JobStatus.ASSIGNED, JobStatus.EN_ROUTE),
    ARRIVE(JobAction.ARRIVE, JobStatus.EN_ROUTE, JobStatus.IN_PROGRESS),
    COMPLETE(JobAction.COMPLETE, JobStatus.IN_PROGRESS, JobStatus.DONE),
}

/**
 * The technician's part of the workflow: the app's only copy of api/workflow.json, which
 * TechnicianFlowTest checks it against. The API's allowedActions stay the authority; this is
 * used only to show a change the API has not answered yet.
 */
object TechnicianFlow {
    /** The status [action] takes a job in [from] to, or null when a technician may not take it. */
    fun next(
        from: JobStatus,
        action: TechnicianAction,
    ): JobStatus? = if (action.from == from) action.to else null

    /** What a technician may do with a job in [status]. */
    fun allowed(status: JobStatus): Set<TechnicianAction> =
        TechnicianAction.entries.filter { it.from == status }.toSet()

    /** Whether the technician is on site, taking photos and work notes (the API takes photos only then). */
    fun worksOnSite(status: JobStatus): Boolean = status == JobStatus.IN_PROGRESS
}
