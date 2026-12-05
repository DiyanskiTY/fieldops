package com.palovtech.fieldops.ui

import kotlinx.serialization.Serializable

// The signed-in app's screens (Navigation Compose, type-safe). Signed out, the app shows the login screen.

@Serializable
data object TodayRoute

@Serializable
data class JobRoute(
    val id: Long,
)

@Serializable
data class CompleteRoute(
    val jobId: Long,
)

@Serializable
data class CameraRoute(
    val jobId: Long,
)
