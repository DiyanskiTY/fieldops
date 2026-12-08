package com.palovtech.fieldops.jobs

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import androidx.work.Configuration
import androidx.work.NetworkType
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.work.testing.SynchronousExecutor
import androidx.work.testing.WorkManagerTestInitHelper
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** How a change asks WorkManager to send the outbox (the worker itself: OutboxWorkerTest). */
@RunWith(RobolectricTestRunner::class)
class OutboxWorkTest {
    private val context: Context = ApplicationProvider.getApplicationContext()
    private lateinit var workManager: WorkManager

    @Before
    fun setUp() {
        WorkManagerTestInitHelper.initializeTestWorkManager(
            context,
            Configuration.Builder().setExecutor(SynchronousExecutor()).build(),
        )
        workManager = WorkManager.getInstance(context)
    }

    private fun sendings(): List<WorkInfo> = workManager.getWorkInfosForUniqueWork(OutboxWork.NAME).get()

    @Test
    fun `a change asks for a sending, as soon as there is a network`() {
        OutboxWork { workManager }.request()
        val sending = sendings().single()
        assertEquals(NetworkType.CONNECTED, sending.constraints.requiredNetworkType)
        assertEquals(WorkInfo.State.ENQUEUED, sending.state)
    }

    @Test
    fun `a change made while a sending waits gets a sending of its own after it`() {
        // Else a change queued just as a sending ends would wait for the next one.
        OutboxWork { workManager }.request()
        OutboxWork { workManager }.request()
        assertEquals(listOf(WorkInfo.State.ENQUEUED, WorkInfo.State.BLOCKED), sendings().map { it.state }.sorted())
    }
}
