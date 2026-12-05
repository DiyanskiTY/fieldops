import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ksp)
    alias(libs.plugins.hilt)
    alias(libs.plugins.room)
    alias(libs.plugins.ktlint)
}

/*
 * Where the app finds the API: -Pfieldops.apiUrl=..., else fieldops.apiUrl in android/local.properties,
 * else the API on this PC as the emulator sees it (10.0.2.2 is the host's localhost).
 */
val localProperties =
    Properties().apply {
        val file = rootProject.file("local.properties")
        if (file.exists()) file.inputStream().use { load(it) }
    }
val apiUrl: String =
    providers.gradleProperty("fieldops.apiUrl").orNull
        ?: localProperties.getProperty("fieldops.apiUrl")
        ?: "http://10.0.2.2:3200/api/"
require(apiUrl.endsWith("/api/")) { "fieldops.apiUrl must end with /api/, got $apiUrl" }

/*
 * Push needs the Firebase project's google-services.json (never committed). Without it the app
 * builds and runs with push off, which is what CI does.
 */
val pushEnabled = file("google-services.json").exists()
if (pushEnabled) apply(plugin = "com.google.gms.google-services")

android {
    namespace = "com.palovtech.fieldops"
    // Current AndroidX and Compose need 37.1 to compile against; the app still targets 36.
    compileSdk {
        version = release(37) { minorApiLevel = 1 }
    }

    defaultConfig {
        applicationId = "com.palovtech.fieldops"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.4.0"
        buildConfigField("String", "API_URL", "\"$apiUrl\"")
        buildConfigField("boolean", "PUSH_ENABLED", pushEnabled.toString())
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    testOptions {
        unitTests.isIncludeAndroidResources = true
    }

    lint {
        abortOnError = true
        checkReleaseBuilds = false
    }

    packaging {
        resources.excludes += "/META-INF/{AL2.0,LGPL2.1}"
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

room {
    schemaDirectory("$projectDir/schemas")
}

ktlint {
    version.set(libs.versions.ktlint)
    android.set(false)
}

// The contract tests read the API's committed snapshots (api/openapi.json, api/workflow.json), its push
// types, its live event names and the status it takes photos in.
val apiDir: File = rootProject.file("../api")
tasks.withType<Test>().configureEach {
    inputs.file(File(apiDir, "openapi.json"))
    inputs.file(File(apiDir, "workflow.json"))
    inputs.file(File(apiDir, "src/modules/push/push-rules.ts"))
    inputs.file(File(apiDir, "src/modules/photos/photos.ts"))
    inputs.file(File(apiDir, "src/modules/realtime/socket-hub.ts"))
    systemProperty("fieldops.apiDir", apiDir.absolutePath)
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.process)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.hilt.lifecycle.viewmodel.compose)

    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.ui.graphics)
    implementation(libs.compose.ui.tooling.preview)
    implementation(libs.compose.material3)
    implementation(libs.compose.material.icons.core)
    debugImplementation(libs.compose.ui.tooling)
    debugImplementation(libs.compose.ui.test.manifest)

    implementation(libs.hilt.android)
    ksp(libs.hilt.compiler)

    implementation(libs.room.runtime)
    implementation(libs.room.ktx)
    ksp(libs.room.compiler)
    implementation(libs.datastore.preferences)

    implementation(libs.camera.camera2)
    implementation(libs.camera.lifecycle)
    implementation(libs.camera.view)
    implementation(libs.coil.compose)
    implementation(libs.coil.network.okhttp)

    implementation(platform(libs.firebase.bom))
    implementation(libs.firebase.messaging)

    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.retrofit)
    implementation(libs.retrofit.kotlinx.serialization)
    implementation(libs.okhttp)

    testImplementation(libs.junit)
    testImplementation(libs.robolectric)
    testImplementation(libs.turbine)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.okhttp.mockwebserver)
    testImplementation(libs.androidx.test.core)
    testImplementation(libs.androidx.test.junit)
    testImplementation(libs.room.testing)
    testImplementation(platform(libs.compose.bom))
    testImplementation(libs.compose.ui.test.junit4)
}
