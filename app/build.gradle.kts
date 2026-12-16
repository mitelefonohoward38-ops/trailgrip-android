plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.google.gms.google-services")
}

android {
    namespace = "com.trailgrip.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.trailgrip.app"
        minSdk = 26
        targetSdk = 34
        versionCode = 23
        versionName = "0.1-dev b23"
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
        viewBinding = true
        buildConfig = true
    }

    androidResources {
        // Los mapas PMTiles se sirven por rangos, así que no deben comprimirse.
        noCompress += "pmtiles"
    }
}

dependencies {
    // Cuentas y datos en la nube
    implementation(platform("com.google.firebase:firebase-bom:33.5.1"))
    implementation("com.google.firebase:firebase-auth")
    implementation("com.google.firebase:firebase-firestore")

    // GPS nativo (sigue grabando con la pantalla apagada)
    implementation("com.google.android.gms:play-services-location:21.3.0")
    implementation("androidx.core:core-ktx:1.13.1")

    // Interfaz
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.6")
    implementation("androidx.activity:activity-ktx:1.9.3")

    // WebView moderno (recursos locales servidos en un origen seguro)
    implementation("androidx.webkit:webkit:1.11.0")

    // Selector nativo de cuentas de Google (Credential Manager)
    implementation("androidx.credentials:credentials:1.3.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.3.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.0")
}











