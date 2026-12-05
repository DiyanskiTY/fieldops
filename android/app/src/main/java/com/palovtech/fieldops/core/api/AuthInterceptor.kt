package com.palovtech.fieldops.core.api

import okhttp3.Interceptor
import okhttp3.Response

/** Where the interceptor gets the login token, and whom it tells that the API no longer takes it. */
interface TokenHolder {
    /** The current token, or null when signed out. */
    val token: String?

    /** The API answered 401 to a request sent with [rejectedToken]. */
    fun onRejected(rejectedToken: String)
}

/** Adds "Authorization: Bearer <token>" while signed in, and reports a 401 to a signed-in request. */
class AuthInterceptor(
    private val tokens: TokenHolder,
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val token = tokens.token
        val request =
            if (token == null) {
                chain.request()
            } else {
                chain
                    .request()
                    .newBuilder()
                    .header("Authorization", "Bearer $token")
                    .build()
            }
        val response = chain.proceed(request)
        // A wrong password is a 401 too, but it is sent without a token.
        if (response.code == 401 && token != null) tokens.onRejected(token)
        return response
    }
}
