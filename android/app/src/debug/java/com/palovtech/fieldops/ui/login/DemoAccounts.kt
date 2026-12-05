package com.palovtech.fieldops.ui.login

/**
 * Debug builds only: the seed's technicians (api/src/db/seeds/demo-data.ts) with its default
 * SEED_DEMO_PASSWORD, as one-tap buttons on the login screen. Release builds have none.
 */
object DemoAccounts {
    private const val PASSWORD = "demo1234"

    val all: List<DemoAccount> =
        listOf(
            DemoAccount("Georgi Ivanov", "tech1@fieldops.local", PASSWORD),
            DemoAccount("Nikolay Dimitrov", "tech2@fieldops.local", PASSWORD),
            DemoAccount("Stefan Kolev", "tech3@fieldops.local", PASSWORD),
        )
}
