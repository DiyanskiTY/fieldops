package com.palovtech.fieldops.support

import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.palovtech.fieldops.core.api.FileLinks
import com.palovtech.fieldops.core.auth.Session
import com.palovtech.fieldops.core.auth.SignedInUser
import com.palovtech.fieldops.core.db.FieldOpsDatabase
import com.palovtech.fieldops.jobs.JobRepository
import com.palovtech.fieldops.jobs.SendRequests
import com.palovtech.fieldops.shift.ShiftTracker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.job
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import java.io.File
import java.time.Instant
import kotlin.coroutines.CoroutineContext

/**
 * A real JobRepository on in-memory Room and a fake API, for the tests of what sits on top of it
 * (Robolectric). 4 Dec 2026, 10:00 in Stara Zagora; [TECH] is signed in once [signIn] has run.
 */
class TestJobs(
    folder: File,
    stores: TestDataStores,
    /** Where Room runs its queries: a test's dispatcher, so the test can wait for them with advanceUntilIdle. */
    queryContext: CoroutineContext? = null,
    /** How a change asks to be sent; by default it is sent at once in the background, as the app's worker would. */
    sends: SendRequests? = null,
) {
    val api = FakeFieldOpsApi().apply { addAccount(TECH) }
    val clock = TestClock(Instant.parse("2026-12-04T08:00:00Z"))
    val db: FieldOpsDatabase =
        Room
            .inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext(), FieldOpsDatabase::class.java)
            .apply {
                // On the test's own thread, which Robolectric calls the main thread.
                queryContext?.let { setQueryCoroutineContext(it).allowMainThreadQueries() }
            }.build()

    /** Where the outbox is sent when a change asks for it, as the app's worker would. */
    private val sending = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    val repo: JobRepository =
        JobRepository(
            db,
            api,
            clock,
            File(folder, "files"),
            FileLinks("http://10.0.2.2:3200/api/"),
            sends ?: SendRequests { sending.launch { repo.sendQueued() } },
        )
    val session = Session(stores.open(), clock, stores.writes)

    /** The technician's shift, on the same fake API (no background sender: told at once or not at all). */
    val shift = ShiftTracker(stores.open("shift"), api, session, RecordingSends(), clock)

    /** Signs [TECH] in; from then on the API answers only while the session has a token, as the real one does. */
    suspend fun signIn() {
        session.load()
        session.signIn(SignedInUser(TECH.id, TECH.name, TECH.email), "token", 3600)
        api.token = { session.token }
    }

    fun close() {
        runBlocking { sending.coroutineContext.job.cancelAndJoin() }
        db.close()
    }
}
