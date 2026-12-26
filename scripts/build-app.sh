#!/bin/sh
# Builds the installers of the app and leaves them in dist/app. Needs Docker; the first time takes about 15 minutes.
#   sh scripts/build-app.sh [version]       by default, the one of the last tag
#   VITRAL_URL=https://... sh scripts/build-app.sh    for another server
set -eu
cd "$(dirname "$0")/.."

VERSION="${1:-$(git describe --tags --abbrev=0 --match 'v*' 2>/dev/null || echo v0.1.0)}"
# Each one takes up to 1 GB of memory: with all the processors, the computer is of no use meanwhile
JOBS="${JOBS:-$((($(nproc) + 1) / 2))}"
export VITRAL_URL="${VITRAL_URL:-https://vitral.xuty.dev}"

# build <linux|windows> <options of Tauri>
build() {
    image="vitral-app-builder:$1"
    docker build --target "$1" --tag "$image" - < native/app/Dockerfile
    shift
    docker run --rm --user "$(id -u):$(id -g)" --env VITRAL_URL --env CARGO_BUILD_JOBS="$JOBS" \
        --volume "$PWD/native:/src" "$image" tauri build --config "{\"version\":\"${VERSION#v}\"}" "$@"
}

build linux --bundles deb,appimage
build windows --bundles nsis --target x86_64-pc-windows-gnu

mkdir -p dist/app
OUT=native/target/installers
cp "$OUT"/release/bundle/deb/*_"${VERSION#v}"_*.deb "$OUT"/release/bundle/appimage/*_"${VERSION#v}"_*.AppImage \
    "$OUT"/x86_64-pc-windows-gnu/release/bundle/nsis/*_"${VERSION#v}"_*.exe dist/app/
ls -lh dist/app
