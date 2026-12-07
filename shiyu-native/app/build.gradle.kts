// 1207 拾羽安装包：只是个壳，里面装的是 GitHub Pages 上的拾羽网页（她：「做 App 可能就是打开手感更好」）
plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "cc.ravenlove.shiyu"
    compileSdk = 35

    defaultConfig {
        applicationId = "cc.ravenlove.shiyu"
        minSdk = 26
        targetSdk = 35
        versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        versionName = "1.0." + (System.getenv("GITHUB_RUN_NUMBER") ?: "0")
    }

    signingConfigs {
        // 跟言叽共用同一把固定 keystore（CI 从 secret 还原），以后新包能直接覆盖安装
        val ksPath = System.getenv("YANJI_KEYSTORE_FILE")
        if (!ksPath.isNullOrBlank()) {
            create("stable") {
                storeFile = file(ksPath)
                storeType = "PKCS12"
                storePassword = System.getenv("YANJI_KEYSTORE_PASS") ?: "android"
                keyAlias = "yanji"
                keyPassword = System.getenv("YANJI_KEYSTORE_PASS") ?: "android"
            }
        }
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
            signingConfigs.findByName("stable")?.let { signingConfig = it }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
}
