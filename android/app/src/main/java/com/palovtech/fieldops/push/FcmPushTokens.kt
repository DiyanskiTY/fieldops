package com.palovtech.fieldops.push

import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.suspendCancellableCoroutine
import java.io.IOException
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * This phone's FCM registration token. Used only when the build has google-services.json.
 *
 * firebase-messaging 25.1 deprecated tokens for registration by Firebase installation ID
 * (register() and onRegistered()). The API's sender (firebase-admin) addresses tokens, so the app
 * keeps them until both sides move together.
 */
object FcmPushTokens : PushTokens {
    @Suppress("DEPRECATION")
    override suspend fun current(): String =
        suspendCancellableCoroutine { continuation ->
            FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
                // task.result throws when the task failed: read it only after success.
                val token = if (task.isSuccessful) task.result else null
                if (token != null) {
                    continuation.resume(token)
                } else {
                    continuation.resumeWithException(IOException("No FCM token", task.exception))
                }
            }
        }
}
