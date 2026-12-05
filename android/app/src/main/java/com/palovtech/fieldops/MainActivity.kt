package com.palovtech.fieldops

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.palovtech.fieldops.core.auth.Session
import com.palovtech.fieldops.push.PushRoute
import com.palovtech.fieldops.push.PushRouting
import com.palovtech.fieldops.ui.FieldOpsNavHost
import com.palovtech.fieldops.ui.theme.FieldOpsTheme
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.flow.MutableStateFlow
import javax.inject.Inject

@AndroidEntryPoint
class MainActivity : ComponentActivity() {
    @Inject lateinit var session: Session

    /** Where a tapped job notification asked to go, until the app has gone there. */
    private val pushRoute = MutableStateFlow<PushRoute?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        // A recreated activity (rotation) still carries the notification's extras: route only once.
        if (savedInstanceState == null) take(intent)
        setContent {
            val route by pushRoute.collectAsStateWithLifecycle()
            FieldOpsTheme {
                Surface(Modifier.fillMaxSize()) {
                    FieldOpsNavHost(session, pushRoute = route, onPushRouteTaken = { pushRoute.value = null })
                }
            }
        }
    }

    /** A notification tapped while the app is open (singleTop). */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        take(intent)
    }

    private fun take(intent: Intent) {
        PushRouting.route(intent)?.let { pushRoute.value = it }
    }
}
