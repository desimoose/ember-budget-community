#!/usr/bin/env bash
# Builds the debug app and installs it on the running emulator. Usage: scripts/android-build.sh
set -euo pipefail
cd "$(dirname "$0")/.."
node scripts/build-mobile.mjs
(cd mobile && npx cap copy android >/dev/null)
(cd mobile/android && ./gradlew assembleDebug --console=plain -q)
SDK="${ANDROID_HOME:-$LOCALAPPDATA/Android/Sdk}"
"$SDK/platform-tools/adb" -s "${EMBER_ANDROID:-emulator-5580}" install -r mobile/android/app/build/outputs/apk/debug/app-debug.apk | tail -1
