#!/bin/sh
# Builds the app and leaves its installers in dist/app. Needs Docker; the first time takes about 15 minutes each.
#   sh scripts/build-app.sh [version] [linux] [windows] [android]     by default, the last tag and all of them
#   VITRAL_URL=https://... sh scripts/build-app.sh                    for another server
#   JOBS=6 sh scripts/build-app.sh                                    faster: each one takes up to 1 GB of memory
# Android needs a key to sign it: sh scripts/android-key.sh
# The pipeline uses it too, with BUILDX=buildx: it has no Docker (scripts/release-app.mjs)
set -eu
cd "$(dirname "$0")/.."

case "${1:-}" in
    [0-9]* | v[0-9]*) VERSION="$1" && shift ;;
    *) VERSION="$(git describe --tags --abbrev=0 --match 'v*' 2>/dev/null || echo v0.1.0)" ;;
esac
VERSION="${VERSION#v}"
KEY="${ANDROID_KEY:-$HOME/.config/vitral/android.jks}"

build() {
    system="$1"
    shift
    ${BUILDX:-docker buildx} build --file native/app/Dockerfile --target "$system-installers" \
        --build-arg "VERSION=$VERSION" ${VITRAL_URL:+--build-arg "VITRAL_URL=$VITRAL_URL"} \
        ${JOBS:+--build-arg "JOBS=$JOBS"} --output type=local,dest=dist/app "$@" native
}

mkdir -p dist/app
[ $# -gt 0 ] || set -- linux windows android
for system in "$@"; do
    if [ "$system" != android ]; then
        build "$system"
    elif [ -f "$KEY" ]; then
        build android --secret "id=android_key,src=$KEY" --secret "id=android_pass,src=${KEY%.jks}.pass"
    else
        echo "There is no key to sign the app of Android: sh scripts/android-key.sh" >&2
        exit 1
    fi
done
ls -lh dist/app
