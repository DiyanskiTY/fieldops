package com.palovtech.fieldops.core.api

import java.util.UUID

/** The parts of POST /jobs/{id}/complete (multipart). ApiContractTest checks them against openapi.json. */
object CompleteForm {
    const val SIGNER_NAME = "signerName"
    const val NOTES = "notes"
    const val OP_ID = "opId"
    const val EXPECTED_UPDATED_AT = "expectedUpdatedAt"
    const val SIGNATURE = "signature"
    val ALL = setOf(SIGNER_NAME, NOTES, OP_ID, EXPECTED_UPDATED_AT, SIGNATURE)
}

/** The parts of POST /jobs/{id}/photos (multipart). */
object PhotoForm {
    const val CLIENT_ID = "clientId"
    const val TAKEN_AT = "takenAt"
    const val PHOTO = "photo"
    val ALL = setOf(CLIENT_ID, TAKEN_AT, PHOTO)
}

/** The API's field limits the app checks before sending (the same numbers as openapi.json). */
object ApiLimits {
    const val SIGNER_NAME_MAX = 120
    const val NOTES_MAX = 4000
}

/** Ids the app makes for a change (opId) or a photo (clientId): a retried request is applied once. */
object ClientIds {
    fun next(): String = UUID.randomUUID().toString()
}
