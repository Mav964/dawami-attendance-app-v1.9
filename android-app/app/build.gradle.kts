plugins {
    id("com.android.application")
}

android {
    namespace = "com.dawami.attendance"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.dawami.attendance"
        minSdk = 29
        targetSdk = 35
        versionCode = 10
        versionName = "1.9"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

val webRoot = rootProject.projectDir.parentFile
val syncWebAssets = tasks.register<Copy>("syncWebAssets") {
    from(webRoot) {
        include(
            "index.html",
            "app.js",
            "styles.css",
            "icon-192.png",
            "manifest.webmanifest",
            "icon.svg",
        )
    }
    into(layout.projectDirectory.dir("src/main/assets/www"))
}

val syncAppIcon = tasks.register<Copy>("syncAppIcon") {
    from(webRoot.resolve("icon-192.png"))
    into(layout.projectDirectory.dir("src/main/res/drawable"))
    rename { "app_icon.png" }
}

tasks.named("preBuild").configure {
    dependsOn(syncWebAssets, syncAppIcon)
}

dependencies {
    implementation("androidx.webkit:webkit:1.18.0")
}
