plugins {
    id("com.android.application")
}

// La versión de la tele va aparte de la de escritorio.
val version = "0.1.5"

android {
    namespace = "app.orbit.tv"
    compileSdk = 37

    defaultConfig {
        applicationId = "io.github.leoarias15.orbit.tv"
        minSdk = 26
        targetSdk = 36
        versionName = version
        versionCode = version.split(".").fold(0) { code, part -> code * 1000 + part.toInt() }
        // Igual que en el escritorio: la clave entra al compilar y no está en el código.
        val tmdbKey = System.getenv("TMDB_API_KEY").orEmpty().trim()
        require(tmdbKey.all { it.isLetterOrDigit() || it in "._-" }) { "TMDB_API_KEY no es válida" }
        buildConfigField("String", "TMDB_API_KEY", "\"$tmdbKey\"")
        // Las teles son ARM; x86_64 es para el emulador.
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64") }
    }

    // La llave está solo en los secretos de GitHub. Sin ella, el APK sale sin firmar.
    val keystore = System.getenv("ORBIT_TV_KEYSTORE")
    if (!keystore.isNullOrEmpty()) {
        signingConfigs.create("release") {
            storeFile = file(keystore)
            storeType = "PKCS12"
            storePassword = System.getenv("ORBIT_TV_KEYSTORE_PASSWORD")
            keyAlias = "orbit-tv"
            keyPassword = System.getenv("ORBIT_TV_KEYSTORE_PASSWORD")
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
    buildFeatures {
        buildConfig = true
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    lint {
        // Orbit no se publica en Google Play.
        disable += "GradleDependency"
    }
    sourceSets["main"].assets.directories.add("build/web")
}

/** La interfaz es la misma del escritorio, compilada para la tele. */
val web = tasks.register<Exec>("web") {
    workingDir = file("../../desktop")
    commandLine("pnpm", "build:tv")
    inputs.dir("../../desktop/src")
    inputs.dir("../../../packages")
    inputs.dir("../../../addons")
    inputs.files("../../desktop/tv.html", "../../desktop/vite.config.ts")
    outputs.dir("build/web")
}
tasks.named("preBuild") { dependsOn(web) }

dependencies {
    // La misma versión con la que se compiló el decodificador de audio de Jellyfin.
    val media3 = "1.9.5"
    implementation("androidx.media3:media3-exoplayer:$media3")
    implementation("androidx.media3:media3-exoplayer-hls:$media3")
    implementation("androidx.media3:media3-exoplayer-dash:$media3")
    implementation("androidx.media3:media3-datasource-okhttp:$media3")
    implementation("androidx.media3:media3-ui:$media3")
    // AC3, DTS y otros sonidos que muchas teles no traen. GPL-3.0, como Orbit.
    implementation("org.jellyfin.media3:media3-ffmpeg-decoder:1.9.0+1")
    implementation("androidx.activity:activity:1.13.1")
    // libtorrent para Android: el motor P2P de la tele, como orbit-p2p en el escritorio.
    implementation("com.frostwire:jlibtorrent-android:2.1.3.5@aar")
    implementation("androidx.webkit:webkit:1.18.0")
    implementation("com.squareup.okhttp3:okhttp:5.5.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20261213")
    testImplementation("com.squareup.okhttp3:mockwebserver3:5.5.1")
}
