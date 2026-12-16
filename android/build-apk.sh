#!/usr/bin/env bash
# Build the Ultima Android prototype APK without Gradle:
# aapt2 + javac + d8 + zipalign + apksigner, debug-signed.
# Requires: JAVA_HOME (JDK 17), ANDROID_HOME with platforms/android-34
# and build-tools/34.0.0. Output: android/build/Ultima-prototype.apk
set -euo pipefail
cd "$(dirname "$0")/.."
: "${JAVA_HOME:?set JAVA_HOME to a JDK 17}"
: "${ANDROID_HOME:?set ANDROID_HOME to an Android SDK}"
export PATH="$JAVA_HOME/bin:$PATH"
BT="$ANDROID_HOME/build-tools/34.0.0"
JAR="$ANDROID_HOME/platforms/android-34/android.jar"
B=android/build
rm -rf "$B"
mkdir -p "$B/assets" "$B/classes" "$B/dex"

# Embed the Tiddy Ultima single-file UI as the app asset.
node build/single-file.mjs --out "$B/assets/Ultima.html"

# Launcher icon: reuse the PWA icon embedded in manifest.webmanifest.
mkdir -p "$B/res/mipmap-xxxhdpi"
cp -r android/res/values "$B/res/"
python3 - "$B/res/mipmap-xxxhdpi/ic_launcher.png" <<'PYEOF'
import json, base64, sys
m = json.load(open('manifest.webmanifest'))
icon = [i for i in m['icons'] if i.get('sizes') == '512x512'][0]['src']
open(sys.argv[1], 'wb').write(base64.b64decode(icon.split(',', 1)[1]))
PYEOF
"$BT/aapt2" compile --dir "$B/res" -o "$B/res.zip"
"$BT/aapt2" link -o "$B/unsigned.apk" -I "$JAR" \
  --manifest android/AndroidManifest.xml \
  -A "$B/assets" \
  --version-code 1 --version-name 0.1-prototype \
  "$B/res.zip"

"$JAVA_HOME/bin/javac" -source 17 -target 17 -cp "$JAR" -d "$B/classes" \
  android/src/com/hshabaka/ultima/MainActivity.java
"$BT/d8" --lib "$JAR" --min-api 26 --output "$B/dex" \
  $(find "$B/classes" -name '*.class')
(cd "$B/dex" && zip -q ../unsigned.apk classes.dex)

"$BT/zipalign" -f 4 "$B/unsigned.apk" "$B/aligned.apk"
if [ ! -f "$B/debug.keystore" ]; then
  "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$B/debug.keystore" \
    -storepass android -keypass android -alias androiddebugkey \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Android Debug,O=Ultima Prototype,C=EG" >/dev/null 2>&1
fi
"$BT/apksigner" sign --ks "$B/debug.keystore" --ks-pass pass:android \
  --key-pass pass:android --out "$B/Ultima-prototype.apk" "$B/aligned.apk"
"$BT/apksigner" verify "$B/Ultima-prototype.apk"
ls -l "$B/Ultima-prototype.apk"
