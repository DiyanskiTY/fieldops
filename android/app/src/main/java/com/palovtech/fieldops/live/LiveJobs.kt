package com.palovtech.fieldops.live

import com.palovtech.fieldops.core.auth.Session
import com.palovtech.fieldops.core.auth.SessionState
import com.palovtech.fieldops.jobs.JobRepository
import com.palovtech.fieldops.push.JobNotifications
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.flatMapLatest

/**
 * Keeps the technician's jobs current while the app is open (ADR 11): live updates over
 * [connection] load what changed over HTTP, and the API's notifications (a job given, changed,
 * cancelled or taken back) are shown as push would show them. Push (FCM) does that while the app is closed.
 */
class LiveJobs(
    private val session: Session,
    private val connection: LiveConnection,
    private val jobs: JobRepository,
    private val notifications: JobNotifications,
) {
    /** Listens while [open] (the app is on screen) and a technician is signed in; returns only when cancelled. */
    @OptIn(ExperimentalCoroutinesApi::class)
    suspend fun run(open: Flow<Boolean>) {
        combine(open, session.state) { isOpen, state ->
            session.token.takeIf { isOpen && state is SessionState.SignedIn }
        }.distinctUntilChanged()
            .flatMapLatest { token -> if (token == null) emptyFlow() else connection.events(token) }
            .collect(::handle)
    }

    private suspend fun handle(event: LiveEvent) {
        when (event) {
            // Nothing that happened while away is replayed. A refused token: the load's 401 signs the technician out.
            LiveEvent.Connected, LiveEvent.Refused -> jobs.refresh()

            // Loading a job the technician lost removes it from the phone.
            is LiveEvent.JobChanged -> jobs.refresh(event.jobId)

            // The API decides what is news, and says it as its push does; it comes after the job's own event.
            is LiveEvent.Notification -> notifications.show(event.title, event.body, event.data)
        }
    }
}
