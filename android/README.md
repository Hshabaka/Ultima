# Ultima Android app (OneDrive sync prototype)

Lightweight Android shell around the Tiddy Ultima single-file UI.
Data persists in app-private storage through a native bridge
(`UltimaAndroid.loadData/saveData`, atomic file replace), autosaved
on every edit and flushed on pause, including per-file sync state
(revs/dirty/conflict/tombstones). Export/import use the Android file
picker (SAF) with the existing Ultima backup zip format. The app is
fully usable offline and signed out.

## OneDrive sync

The existing JS sync engine runs in the WebView against the same
OneDrive app folder as web Ultima (same Microsoft app registration,
`Files.ReadWrite.AppFolder` scope): rev-based, offline edits queue,
conflicts are user-chosen, deletes never silent, wrong-account /
empty-folder guard intact. First sign-in drops the untouched welcome
seed, downloads existing cloud data, uploads local-only items, and
surfaces same-file edits as conflicts — nothing is wiped.

The native side owns sign-in and tokens only:

- OAuth2 authorization code + PKCE in the system browser, returning
  via `msauth://com.hshabaka.ultima/<signature-hash>`.
- Access + refresh tokens are AES-GCM encrypted with an Android
  Keystore key in app-private storage. The refresh token never
  enters the WebView, the data block, exports, or logs; JS receives
  only a short-lived access token to call Graph.
- Disconnect (Settings > Login) deletes the native tokens and
  forgets sync state, keeping every local file.

The manifest declares one permission: INTERNET (Microsoft sign-in +
Graph). The embedded page's CSP allows only Microsoft endpoints.

## Signing (important)

The `msauth://` redirect URI is tied to the signing certificate, so
test builds must use one stable keystore, kept **outside the repo**
(never commit it or its password):

    JAVA_HOME=... ANDROID_HOME=... \
    ULTIMA_KEYSTORE=/path/to/ultima.keystore \
    ULTIMA_KEYSTORE_PASS_FILE=/path/to/password.txt \
    bash android/build-apk.sh

Without those variables the build falls back to a throwaway debug
key and OneDrive sign-in will not work (the redirect will not match
Azure). The first stable-signed build cannot upgrade over the old
debug-signed prototype: uninstall the old prototype first (its
synthetic data is lost), then install the new APK.

Azure (Microsoft Entra admin center > App registrations > the Ultima
app > Authentication > Add a platform > Mobile and desktop
applications) must contain the exact redirect URI for the keystore
in use; `js/onedrive-auth.js` (`ANDROID_REDIRECT`) carries the
current value and must match.

Build (no Gradle): JDK 17 + Android SDK platform 34 / build-tools 34.
Output: `android/build/Ultima-sync-prototype.apk`.
