package com.palovtech.fieldops.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.toRoute
import com.palovtech.fieldops.core.auth.Session
import com.palovtech.fieldops.core.auth.SessionState
import com.palovtech.fieldops.push.PushRoute
import com.palovtech.fieldops.ui.camera.CameraScreen
import com.palovtech.fieldops.ui.complete.CompleteScreen
import com.palovtech.fieldops.ui.job.JobScreen
import com.palovtech.fieldops.ui.login.LoginScreen
import com.palovtech.fieldops.ui.today.NotificationsCard
import com.palovtech.fieldops.ui.today.TodayScreen
import kotlinx.serialization.Serializable

@Serializable
data object LoginRoute

/** Where the camera screen leaves the path of the photo it saved, for the job screen below it. */
private const val CAPTURED_PHOTO = "capturedPhoto"

/** The app's screens. Signed out, only the login screen; the session decides, and navigation follows it. */
@Composable
fun FieldOpsNavHost(
    session: Session,
    pushRoute: PushRoute?,
    onPushRouteTaken: () -> Unit,
) {
    val sessionState by session.state.collectAsStateWithLifecycle()
    if (sessionState == SessionState.Loading) {
        Box(Modifier.fillMaxSize())
        return
    }
    val nav = rememberNavController()
    val signedIn = sessionState is SessionState.SignedIn
    LaunchedEffect(signedIn) { nav.showFirstScreen(signedIn) }
    var takenBack by rememberSaveable { mutableStateOf(false) }
    // A tapped notification, once signed in (after a login, if the session had expired).
    LaunchedEffect(pushRoute, signedIn) {
        if (!signedIn || pushRoute == null) return@LaunchedEffect
        when (pushRoute) {
            is PushRoute.OpenJob -> {
                nav.navigate(JobRoute(pushRoute.jobId)) {
                    popUpTo<TodayRoute>()
                    launchSingleTop = true
                }
            }

            is PushRoute.OpenToday -> {
                nav.popBackStack<TodayRoute>(inclusive = false)
                takenBack = pushRoute.takenBack
            }
        }
        onPushRouteTaken()
    }
    NavHost(nav, startDestination = if (signedIn) TodayRoute else LoginRoute) {
        composable<LoginRoute> { LoginScreen() }
        composable<TodayRoute> {
            TodayScreen(
                onOpenJob = { nav.navigate(JobRoute(it)) },
                takenBack = takenBack,
                onTakenBackShown = { takenBack = false },
                header = { NotificationsCard() },
            )
        }
        composable<JobRoute> { entry ->
            val id = entry.toRoute<JobRoute>().id
            val capturedPhoto by entry.savedStateHandle
                .getStateFlow<String?>(
                    CAPTURED_PHOTO,
                    null,
                ).collectAsStateWithLifecycle()
            JobScreen(
                onBack = { nav.popBackStack() },
                onComplete = { nav.navigate(CompleteRoute(id)) },
                onAddPhoto = { nav.navigate(CameraRoute(id)) },
                capturedPhoto = capturedPhoto,
                onCapturedPhotoTaken = { entry.savedStateHandle[CAPTURED_PHOTO] = null },
            )
        }
        composable<CompleteRoute> {
            CompleteScreen(onDone = { nav.popBackStack() }, onBack = { nav.popBackStack() })
        }
        composable<CameraRoute> {
            CameraScreen(
                onCaptured = { file ->
                    // A result for the job screen below: its entry's SavedStateHandle (not its ViewModel's).
                    nav.previousBackStackEntry?.savedStateHandle?.set(CAPTURED_PHOTO, file.path)
                    nav.popBackStack()
                },
                onCancel = { nav.popBackStack() },
            )
        }
    }
}

/** Signing in or out starts the app over at its first screen, with nothing to go back to. */
private fun NavHostController.showFirstScreen(signedIn: Boolean) {
    val onLogin = currentDestination?.hasRoute<LoginRoute>() == true
    if (signedIn == !onLogin) return
    navigate(if (signedIn) TodayRoute else LoginRoute) {
        popUpTo(graph.id) { inclusive = true }
    }
}
