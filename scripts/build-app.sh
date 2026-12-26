#!/bin/sh
# Builds the app and leaves its installers in dist/app. Needs Docker; the first time takes about 15 minutes each.
#   sh scripts/build-app.sh [version] [linux] [windows] [android]     by default, the last tag and all of them
#   VITRAL_URL=https://... sh scripts/build-app.sh                    for another server
# Android needs a key to sign it: sh scripts/android-key.sh
set -eu
cd "$(dirname "$0")/.."

case "${1:-}" in
    [0-9]* | v[0-9]*) VERSION="$1" && shift ;;
    *) VERSION="$(git describe --tags --abbrev=0 --match 'v*' 2>/dev/null || echo v0.1.0)" ;;
esac
VERSION="${VERSION#v}"
# Each one takes up to 1 GB of memory: with all the processors, the computer is of no use meanwhile
JOBS="${JOBS:-$((($(nproc) + 1) / 2))}"
KEY="${ANDROID_KEY:-$HOME/.config/vitral/android.jks}"
OUT=native/target/installers
export VITRAL_URL="${VITRAL_URL:-https://vitral.xuty.dev}"

# run <linux|windows|android> <options of docker, or --> <command>
run() {
    image="vitral-app-builder:$1"
    docker build --target "$1" --tag "$image" - < native/app/Dockerfile
    shift
    docker run --rm --user "$(id -u):$(id -g)" --env VITRAL_URL --env CARGO_BUILD_JOBS="$JOBS" \
        --env CONFIG="{\"version\":\"$VERSION\"}" --volume "$PWD/native:/src" "$image" "$@"
}

build_linux() {
    run linux sh -c 'tauri build --bundles deb,appimage --config "$CONFIG"'
    cp "$OUT"/release/bundle/deb/*_"$VERSION"_*.deb "$OUT"/release/bundle/appimage/*_"$VERSION"_*.AppImage dist/app/
}

build_windows() {
    run windows sh -c 'tauri build --bundles nsis --target x86_64-pc-windows-gnu --config "$CONFIG"'
    cp "$OUT"/x86_64-pc-windows-gnu/release/bundle/nsis/*_"$VERSION"_*.exe dist/app/
}

# The project of Android is generated each time: what is ours is in native/android, and Tauri joins them
build_android() {
    if [ ! -f "$KEY" ]; then
        echo "There is no key to sign the app of Android: sh scripts/android-key.sh" >&2
        return 1
    fi

    run android sh -euc '
        rm -rf gen/android
        tauri android init --ci --skip-targets-install
        tauri icon icons/android/icon.json --output /tmp/icons > /dev/null
        cp -r /tmp/icons/android/* gen/android/app/src/main/res/
        tauri android build --ci --apk --target aarch64 --config "$CONFIG"
    '
    docker run --rm --user "$(id -u):$(id -g)" --volume "$PWD:/vitral" --volume "$(dirname "$KEY"):/key:ro" \
        --workdir /vitral vitral-app-builder:android /sdk/build-tools/36.0.0/apksigner sign \
        --ks "/key/$(basename "$KEY")" --ks-pass "file:/key/$(basename "$KEY" .jks).pass" \
        --out "dist/app/Vitral_${VERSION}_arm64.apk" --v4-signing-enabled false \
        native/app/gen/android/app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk
}

mkdir -p dist/app
[ $# -gt 0 ] || set -- linux windows android
for system in "$@"; do
    "build_$system"
done
ls -lh dist/app
