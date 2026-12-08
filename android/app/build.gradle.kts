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
 * The release's version: -Pfieldops.version=1.2.3 (CI takes it from the tag v1.2.3), with the
 * version code 10203, so every release installs over the one before.
 */
val version: String = providers.gradleProperty("fieldops.version").orNull ?: "0.5.0"
val versionParts =
    requireNotNull(Regex("""(\d+)\.(\d+)\.(\d+)""").matchEntire(version)) {
        "fieldops.version must look like 1.2.3, got $version"
    }.destructured.toList().map(String::toInt)

/*
 * The release key: the keystore file and its passwords from the environment (CI's secrets) or
 * Gradle properties, never from the repository. A release is not built without them.
 */
val signingKeys =
    listOf("FIELDOPS_KEYSTORE_FILE", "FIELDOPS_KEYSTORE_PASSWORD", "FIELDOPS_KEY_ALIAS", "FIELDOPS_KEY_PASSWORD")
val signing: Map<String, String> =
    signingKeys
        .mapNotNull { key ->
            (providers.environmentVariable(key).orNull ?: providers.gradleProperty(key).orNull)?.let { key to it }
        }.toMap()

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
        versionCode = versionParts[0] * 10_000 + versionParts[1] * 100 + versionParts[2]
        versionName = version
        buildConfigField("String", "API_URL", "\"$apiUrl\"")
        buildConfigField("boolean", "PUSH_ENABLED", pushEnabled.toString())
    }

    signingConfigs {
        if (signing.size == signingKeys.size) {
            create("release") {
                storeFile = file(signing.getValue("FIELDOPS_KEYSTORE_FILE"))
                storePassword = signing.getValue("FIELDOPS_KEYSTORE_PASSWORD")
                keyAlias = signing.getValue("FIELDOPS_KEY_ALIAS")
                keyPassword = signing.getValue("FIELDOPS_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("release")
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

// A release goes to phones outside this PC: it talks HTTPS, and it is signed with the release key.
val missingSigning = signingKeys - signing.keys
val checkRelease by tasks.registering {
    // Plain values, not the script's: the configuration cache keeps the task without the script.
    val url = apiUrl
    val missing = missingSigning.toList()
    doLast {
        require(url.startsWith("https://")) {
            "A release talks to the API over HTTPS: build it with -Pfieldops.apiUrl=https://<host>/api/ (got $url)"
        }
        require(missing.isEmpty()) {
            "A release is signed with the release key: set $missing (environment or Gradle properties)"
        }
    }
}
tasks.matching { it.name == "preReleaseBuild" }.configureEach { dependsOn(checkRelease) }

// The contract tests read the API's committed snapshots (api/openapi.json, api/workflow.json), its push
// types and data, its live event names and the status it takes photos in.
val apiDir: File = rootProject.file("../api")
tasks.withType<Test>().configureEach {
    inputs.file(File(apiDir, "openapi.json"))
    inputs.file(File(apiDir, "workflow.json"))
    inputs.file(File(apiDir, "src/modules/push/push-rules.ts"))
    inputs.file(File(apiDir, "src/modules/push/push-sender.ts"))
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
    implementation(libs.work.runtime)
    implementation(libs.androidx.hilt.work)
    ksp(libs.androidx.hilt.compiler)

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
    implementation(libs.play.services.location)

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
    testImplementation(libs.work.testing)
    testImplementation(platform(libs.compose.bom))
    testImplementation(libs.compose.ui.test.junit4)
}
