package com.palovtech.fieldops.ui.login

import androidx.compose.foundation.text.input.setTextAndPlaceCursorAtEnd
import com.palovtech.fieldops.core.auth.AuthRepository
import com.palovtech.fieldops.core.auth.Session
import com.palovtech.fieldops.core.auth.SessionState
import com.palovtech.fieldops.core.auth.SignInResult
import com.palovtech.fieldops.core.auth.SignedInUser
import com.palovtech.fieldops.push.DeviceRegistration
import com.palovtech.fieldops.push.PushOff
import com.palovtech.fieldops.support.FakeFieldOpsApi
import com.palovtech.fieldops.support.MainDispatcherRule
import com.palovtech.fieldops.support.TECH
import com.palovtech.fieldops.support.TestClock
import com.palovtech.fieldops.support.TestDataStores
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import java.time.Instant

class LoginViewModelTest {
    @get:Rule val main = MainDispatcherRule()

    @get:Rule val stores = TestDataStores()

    private val api = FakeFieldOpsApi().apply { addAccount(TECH) }
    private lateinit var session: Session

    private suspend fun viewModel(): LoginViewModel {
        session =
            Session(
                stores.open(),
                TestClock(Instant.parse("2026-12-04T08:00:00Z")),
                stores.writes,
            )
        session.load()
        return LoginViewModel(AuthRepository(api, session, {}, DeviceRegistration(api, PushOff)), session)
    }

    /** Sign-in finishes on DataStore's own thread: wait for its answer. */
    private suspend fun LoginViewModel.settle() = state.first { !it.busy }

    @Test
    fun `the right password signs the technician in`() =
        runTest {
            val vm = viewModel()
            vm.email.setTextAndPlaceCursorAtEnd(TECH.email)
            vm.password.setTextAndPlaceCursorAtEnd("secret")
            vm.signIn()
            vm.settle()

            assertEquals(SessionState.SignedIn(SignedInUser(TECH.id, TECH.name, TECH.email)), session.state.value)
            assertFalse(vm.state.value.busy)
            assertNull(vm.state.value.error)
            assertEquals("the password is not kept", "", vm.password.text.toString())
        }

    @Test
    fun `a wrong password is said, and the email stays`() =
        runTest {
            val vm = viewModel()
            vm.email.setTextAndPlaceCursorAtEnd(TECH.email)
            vm.password.setTextAndPlaceCursorAtEnd("wrong")
            vm.signIn()
            vm.settle()

            assertEquals(SignInResult.WrongCredentials, vm.state.value.error)
            assertEquals(TECH.email, vm.email.text.toString())
            vm.clearError()
            assertNull(vm.state.value.error)
        }

    @Test
    fun `nothing is sent without an email and a password`() =
        runTest {
            val vm = viewModel()
            assertFalse(vm.canSubmit)
            vm.email.setTextAndPlaceCursorAtEnd("   ")
            vm.password.setTextAndPlaceCursorAtEnd("secret")
            assertFalse(vm.canSubmit)

            vm.signIn()
            vm.settle()
            assertTrue(api.calls.isEmpty())
        }

    @Test
    fun `after an expired session the email is filled in and the screen says why`() =
        runTest {
            val vm = viewModel()
            vm.email.setTextAndPlaceCursorAtEnd(TECH.email)
            vm.password.setTextAndPlaceCursorAtEnd("secret")
            vm.signIn()
            vm.settle()
            session.onRejected(checkNotNull(session.token))

            val again = LoginViewModel(AuthRepository(api, session, {}, DeviceRegistration(api, PushOff)), session)
            assertEquals(TECH.email, again.email.text.toString())
            assertTrue(again.state.value.expired)
        }

    @Test
    fun `the debug build offers the seed's technicians, one tap signs in`() =
        runTest {
            val vm = viewModel()
            val first =
                vm.state.value.demoAccounts
                    .first()
            assertEquals(3, vm.state.value.demoAccounts.size)
            api.addAccount(TECH.copy(email = first.email), first.password)

            vm.useDemo(first)
            vm.settle()
            assertTrue(session.state.value is SessionState.SignedIn)
        }
}
