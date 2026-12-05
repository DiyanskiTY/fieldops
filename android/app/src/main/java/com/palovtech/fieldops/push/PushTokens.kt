package com.palovtech.fieldops.push

/** This phone's push address (the FCM registration token). FCM in the app, or [PushOff]. */
interface PushTokens {
    /** The current token, or null when push is off. */
    suspend fun current(): String?
}

/** No google-services.json in the build: the app runs without push notifications. */
object PushOff : PushTokens {
    override suspend fun current(): String? = null
}
