package com.palovtech.fieldops.support

import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.palovtech.fieldops.core.api.FileLinks
import com.palovtech.fieldops.core.auth.Session
import com.palovtech.fieldops.core.auth.SignedInUser
import com.palovtech.fieldops.core.db.FieldOpsDatabase
import com.palovtech.fieldops.jobs.JobRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import java.io.File
import java.time.Instant

/**
 * A real JobRepository on in-memory Room and a fake API, for the tests of what sits on top of it
 * (Robolectric). 4 Dec 2026, 10:00 in Stara Zagora; [TECH] is signed in once [signIn] has run.
 */
class TestJobs(
    folder: File,
    stores: TestDataStores,
) {
    val api = FakeFieldOpsApi().apply { addAccount(TECH) }
    val clock = TestClock(Instant.parse("2026-12-04T08:00:00Z"))
    val db: FieldOpsDatabase =
        Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext(), FieldOpsDatabase::class.java).build()
    val repo = JobRepository(db, api, clock, File(folder, "files"), FileLinks("http://10.0.2.2:3200/api/"))
    val session = Session(stores.open(), clock, stores.writes)

    suspend fun signIn() {
        session.load()
        session.signIn(SignedInUser(TECH.id, TECH.name, TECH.email), "token", 3600)
    }

    fun close() = db.close()
}
