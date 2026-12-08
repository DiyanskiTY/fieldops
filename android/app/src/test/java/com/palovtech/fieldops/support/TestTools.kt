package com.palovtech.fieldops.support

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.Preferences
import com.palovtech.fieldops.jobs.SendRequests
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.job
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.runBlocking
import org.junit.rules.ExternalResource
import org.junit.rules.TemporaryFolder
import java.io.File
import java.time.Clock
import java.time.Instant
import java.time.ZoneId

/** Counts the requests to send the outbox; the test sends when it wants (JobRepository.sendQueued). */
class RecordingSends : SendRequests {
    var requests = 0
        private set

    override fun request() {
        requests++
    }
}

/** A clock the test moves by hand, in the company's time zone. */
class TestClock(
    var instant: Instant,
    private val zone: ZoneId = ZoneId.of("Europe/Sofia"),
) : Clock() {
    override fun getZone(): ZoneId = zone

    override fun withZone(zone: ZoneId): Clock = TestClock(instant, zone)

    override fun instant(): Instant = instant
}

/**
 * A JUnit rule for DataStores on files in its own temporary folder, and the scope Session writes
 * in. After each test it waits for those writes and closes the stores before the folder goes, so
 * no write outlives its test. [restart] closes the stores, as when the app is killed.
 */
class TestDataStores : ExternalResource() {
    private val folder = TemporaryFolder()
    private val scopes = mutableListOf<CoroutineScope>()

    /** Where Session launches its storage writes. */
    val writes = CoroutineScope(Dispatchers.IO + SupervisorJob())

    val dir: File get() = folder.root

    override fun before() = folder.create()

    override fun after() {
        runBlocking {
            awaitWrites()
            restart()
        }
        writes.cancel()
        folder.delete()
    }

    fun open(name: String = "session"): DataStore<Preferences> {
        val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())
        scopes += scope
        return PreferenceDataStoreFactory.create(scope = scope) { File(dir, "$name.preferences_pb") }
    }

    suspend fun awaitWrites() =
        writes.coroutineContext.job.children
            .toList()
            .joinAll()

    suspend fun restart() {
        scopes.forEach { it.coroutineContext.job.cancelAndJoin() }
        scopes.clear()
    }
}
