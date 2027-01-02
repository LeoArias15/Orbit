pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode = RepositoriesMode.FAIL_ON_PROJECT_REPOS
    repositories {
        google()
        mavenCentral()
        // El motor torrent de la tele (libtorrent para Android).
        maven { url = uri("https://dl.frostwire.com/maven") }
    }
}
rootProject.name = "orbit-tv"
include(":app")
