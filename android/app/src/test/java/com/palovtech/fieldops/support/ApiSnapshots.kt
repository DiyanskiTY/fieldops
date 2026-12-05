package com.palovtech.fieldops.support

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import java.io.File

/** The API's committed snapshots, api/openapi.json and api/workflow.json (Gradle passes their folder). */
object ApiSnapshots {
    private val apiDir: File by lazy {
        val path =
            checkNotNull(System.getProperty("fieldops.apiDir")) {
                "fieldops.apiDir is not set: run the tests through Gradle"
            }
        File(path)
    }

    val openApi: JsonObject by lazy { read("openapi.json") }
    val workflow: JsonObject by lazy { read("workflow.json") }

    /** A source file of the API's, for a rule no snapshot holds (Gradle lists each one as a test input). */
    fun source(path: String): String = File(apiDir, path).readText()

    private fun read(name: String): JsonObject = Json.parseToJsonElement(File(apiDir, name).readText()).jsonObject
}

/** The element at [keys], one object key after another; fails the test when one is missing. */
fun JsonElement.at(vararg keys: String): JsonElement =
    keys.fold(this) { element, key ->
        checkNotNull(element.jsonObject[key]) { "no \"$key\" in ${element.toString().take(200)}" }
    }
