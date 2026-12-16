# Ultima Android prototype

Lightweight Android shell around the Tiddy Ultima single-file UI.
Fully offline: the manifest declares no INTERNET permission.
Data persists in app-private storage through a native bridge
(`UltimaAndroid.loadData/saveData`, atomic file replace), autosaved
on every edit and flushed on pause. Export/import use the Android
file picker (SAF) with the existing Ultima backup zip format.

Build (no Gradle): JDK 17 + Android SDK platform 34 / build-tools 34.

    JAVA_HOME=... ANDROID_HOME=... bash android/build-apk.sh

Output: `android/build/Ultima-prototype.apk` (debug-signed test build;
install directly, Android will warn about unknown apps).

Out of scope in this prototype: OneDrive/Dropbox sync. Next step would
run the existing sync engine in the WebView with an OAuth redirect
suitable for an app (custom scheme / App Links) — the data records are
already the same format the sync layer uses.
