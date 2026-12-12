plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// DroidDeck publie son proot modifié (GPL-2.0+) dans un pack de 2 fichiers.
// Le pack est récupéré au build, vérifié, puis embarqué en jniLibs pour que
// l'application puisse l'exécuter (Android 10+ interdit d'exécuter un binaire
// écrit dans ses propres fichiers).
val prootSha256 = "7800e188363f2b99485e8b9e4f68ea77eb65b088ca66b9e508a3a0938acea394"

android {
    namespace = "io.github.jfdedit3.ubuntukde"
    compileSdk = 35

    defaultConfig {
        applicationId = "io.github.jfdedit3.ubuntukde"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
        ndk {
            abiFilters += "arm64-v8a"
        }
        buildConfigField("String", "PROOT_SHA256", "\"$prootSha256\"")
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

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        buildConfig = true
    }

    // Obligatoire : proot est exécuté depuis le dossier des bibliothèques
    // natives, qui n'existe qu'avec l'extraction des .so.
    packaging {
        jniLibs {
            useLegacyPackaging = true
        }
    }
}

dependencies {
    implementation("org.apache.commons:commons-compress:1.27.1")
    implementation("io.airlift:aircompressor:0.27")
    testImplementation("junit:junit:4.13.2")
}

val jniDir = layout.projectDirectory.dir("src/main/jniLibs/arm64-v8a")
val fetchScript = rootProject.file("scripts/fetch-proot.mjs")

val fetchProot = tasks.register<Exec>("fetchProot") {
    group = "build"
    description = "Récupère le proot de DroidDeck pour arm64-v8a."
    workingDir(rootProject.projectDir)
    commandLine("node", fetchScript.absolutePath)
    inputs.file(fetchScript)
    inputs.property("sha256", prootSha256)
    outputs.dir(jniDir)
}

tasks.named("preBuild") {
    dependsOn(fetchProot)
}
