package com.palovtech.fieldops.support

import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.descriptors.SerialKind
import kotlinx.serialization.descriptors.StructureKind
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/** Which way a DTO travels: what the app reads must cover the API's answers; what it sends must fit the API. */
enum class Direction { RESPONSE, REQUEST }

/**
 * Compares a kotlinx.serialization descriptor with a JSON schema from openapi.json and returns
 * every difference, as "path: problem". Field names, types, nullability, enums and required
 * fields are checked; the DTO may leave out fields of an answer it does not use.
 */
class OpenApiContract(
    private val openApi: JsonObject,
) {
    fun schema(name: String): JsonObject = openApi.at("components", "schemas", name).jsonObject

    fun differences(
        descriptor: SerialDescriptor,
        schema: JsonObject,
        direction: Direction,
    ): List<String> = mutableListOf<String>().also { compare(descriptor, schema, direction, descriptor.serialName, it) }

    private fun resolve(schema: JsonObject): JsonObject {
        val ref = schema["\$ref"]?.jsonPrimitive?.content ?: return schema
        return schema(ref.removePrefix("#/components/schemas/"))
    }

    /** anyOf [X, {type: null}] is X, nullable. */
    private fun unwrap(schema: JsonObject): Pair<JsonObject, Boolean> {
        val resolved = resolve(schema)
        val anyOf = resolved["anyOf"]?.jsonArray ?: return resolved to false
        val nonNull = anyOf.map { it.jsonObject }.filter { it["type"]?.jsonPrimitive?.content != "null" }
        require(nonNull.size == 1) { "unsupported anyOf: $resolved" }
        return resolve(nonNull.single()) to (nonNull.size < anyOf.size)
    }

    private fun compare(
        descriptor: SerialDescriptor,
        rawSchema: JsonObject,
        direction: Direction,
        path: String,
        out: MutableList<String>,
    ) {
        val (schema, nullable) = unwrap(rawSchema)
        if (descriptor.isNullable != nullable) {
            out += "$path: the app has nullable=${descriptor.isNullable}, the API nullable=$nullable"
        }
        val type = schema["type"]?.jsonPrimitive?.content
        when (descriptor.kind) {
            StructureKind.CLASS -> {
                compareObject(descriptor, schema, direction, path, out)
            }

            StructureKind.LIST -> {
                if (type != "array") {
                    out += "$path: a list in the app, $type in the API"
                } else {
                    compare(
                        descriptor.getElementDescriptor(0),
                        schema.at("items").jsonObject,
                        direction,
                        "$path[]",
                        out,
                    )
                }
            }

            SerialKind.ENUM -> {
                compareEnum(descriptor, schema, direction, path, out)
            }

            PrimitiveKind.STRING -> {
                expectType(type, "string", path, out)
            }

            PrimitiveKind.LONG, PrimitiveKind.INT -> {
                expectType(type, "integer", path, out)
            }

            PrimitiveKind.DOUBLE -> {
                expectType(type, "number", path, out)
            }

            PrimitiveKind.BOOLEAN -> {
                expectType(type, "boolean", path, out)
            }

            else -> {
                out += "$path: ${descriptor.kind} is not supported by this check"
            }
        }
    }

    private fun compareObject(
        descriptor: SerialDescriptor,
        schema: JsonObject,
        direction: Direction,
        path: String,
        out: MutableList<String>,
    ) {
        if (schema["type"]?.jsonPrimitive?.content != "object") {
            out += "$path: an object in the app, ${schema["type"]} in the API"
            return
        }
        val properties = schema["properties"]?.jsonObject ?: JsonObject(emptyMap())
        val required =
            schema["required"]
                ?.jsonArray
                ?.map { it.jsonPrimitive.content }
                ?.toSet()
                .orEmpty()
        val names = (0 until descriptor.elementsCount).map { descriptor.getElementName(it) }.toSet()
        for (index in 0 until descriptor.elementsCount) {
            val name = descriptor.getElementName(index)
            val property = properties[name]?.jsonObject
            if (property == null) {
                out += "$path.$name: not in the API"
                continue
            }
            val optionalInApp = descriptor.isElementOptional(index)
            when (direction) {
                Direction.RESPONSE -> {
                    if (name !in required && !optionalInApp) {
                        out += "$path.$name: the API may leave it out, the app requires it"
                    }
                }

                Direction.REQUEST -> {
                    if (name in required && optionalInApp) {
                        out += "$path.$name: the API requires it, the app may leave it out"
                    }
                }
            }
            compare(descriptor.getElementDescriptor(index), property, direction, "$path.$name", out)
        }
        if (direction == Direction.REQUEST) {
            (required - names).forEach { out += "$path.$it: required by the API, missing in the app" }
        }
    }

    private fun compareEnum(
        descriptor: SerialDescriptor,
        schema: JsonObject,
        direction: Direction,
        path: String,
        out: MutableList<String>,
    ) {
        val inApp = (0 until descriptor.elementsCount).map { descriptor.getElementName(it) }.toSet()
        val inApi =
            schema["enum"]?.jsonArray?.map { it.jsonPrimitive.content }?.toSet()
                ?: return run { out += "$path: an enum in the app, not in the API" }
        when (direction) {
            Direction.RESPONSE -> (inApi - inApp).forEach { out += "$path: the app cannot read \"$it\"" }
            Direction.REQUEST -> (inApp - inApi).forEach { out += "$path: the API does not accept \"$it\"" }
        }
    }

    private fun expectType(
        actual: String?,
        expected: String,
        path: String,
        out: MutableList<String>,
    ) {
        if (actual != expected) out += "$path: $expected in the app, $actual in the API"
    }
}
