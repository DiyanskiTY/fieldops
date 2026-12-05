package com.palovtech.fieldops.core.api

import okhttp3.HttpUrl.Companion.toHttpUrl

/** The API returns file links relative to its origin (/api/files/...?exp&sig); the app needs them whole. */
class FileLinks(
    apiUrl: String,
) {
    private val base = apiUrl.toHttpUrl()

    fun resolve(link: String): String = checkNotNull(base.resolve(link)) { "Not a link: $link" }.toString()
}
