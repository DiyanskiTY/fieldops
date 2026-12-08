package com.palovtech.fieldops.jobs

/**
 * Asks for the outbox to be sent soon, by its one sender ([JobRepository.sendQueued]): the
 * background worker in the app (OutboxWork), or the test itself. Returns at once.
 */
fun interface SendRequests {
    fun request()
}
