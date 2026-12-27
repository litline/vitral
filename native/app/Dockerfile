# Builds the installers of the app, in a computer and in the pipeline: scripts/build-app.sh. The context is `native`, and
# each system has its stage, `*-installers`, with only the files to publish

# What both need
FROM node:24-bookworm-slim AS tools
RUN npm install --global @tauri-apps/cli@2.13.1

# An old Ubuntu, because what is built here only works with the same C library or a newer one
FROM ubuntu:22.04 AS linux
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install --yes --no-install-recommends \
        build-essential ca-certificates curl file libayatana-appindicator3-dev libgtk-3-dev librsvg2-dev libssl-dev \
        libwebkit2gtk-4.1-dev libxdo-dev pkg-config wget xdg-utils \
    && rm -rf /var/lib/apt/lists/*
COPY --from=tools /usr/local /usr/local
ENV RUSTUP_HOME=/rust/rustup PATH=/rust/cargo/bin:$PATH
RUN curl -sSf https://sh.rustup.rs | CARGO_HOME=/rust/cargo sh -s -- -y --profile minimal --default-toolchain 1.101.0
# AppImage: there is no FUSE inside of a container
ENV APPIMAGE_EXTRACT_AND_RUN=1 CARGO_HOME=/src/target/installers/registry CARGO_TARGET_DIR=/src/target/installers \
    HOME=/tmp
WORKDIR /src/app

FROM linux AS linux-build
ARG VERSION
ARG VITRAL_URL=https://vitral.litline.dev
# Each one takes up to 1 GB of memory
ARG JOBS=3
COPY . /src
RUN --mount=type=cache,id=vitral-app-linux,target=/src/target \
    CARGO_BUILD_JOBS="$JOBS" VITRAL_URL="$VITRAL_URL" \
        tauri build --bundles deb,appimage --config "{\"version\":\"$VERSION\"}" \
    && mkdir /out && cd /src/target/installers/release/bundle \
    && cp deb/*_"$VERSION"_*.deb appimage/*_"$VERSION"_*.AppImage /out/

FROM scratch AS linux-installers
COPY --from=linux-build /out /

# With the tools of GNU: the ones of Microsoft ask to accept a licence. Tauri needs NSIS 3.09 or newer
FROM debian:trixie-slim AS windows
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install --yes --no-install-recommends \
        build-essential ca-certificates curl gcc-mingw-w64-x86-64 g++-mingw-w64-x86-64 nsis \
    && rm -rf /var/lib/apt/lists/*
COPY --from=tools /usr/local /usr/local
ENV RUSTUP_HOME=/rust/rustup PATH=/rust/cargo/bin:$PATH
RUN curl -sSf https://sh.rustup.rs | CARGO_HOME=/rust/cargo sh -s -- -y --profile minimal \
        --default-toolchain 1.101.0 --target x86_64-pc-windows-gnu
ENV CARGO_HOME=/src/target/installers/registry CARGO_TARGET_DIR=/src/target/installers HOME=/tmp
WORKDIR /src/app

FROM windows AS windows-build
ARG VERSION
ARG VITRAL_URL=https://vitral.litline.dev
# Each one takes up to 1 GB of memory
ARG JOBS=3
COPY . /src
RUN --mount=type=cache,id=vitral-app-windows,target=/src/target \
    CARGO_BUILD_JOBS="$JOBS" VITRAL_URL="$VITRAL_URL" \
        tauri build --bundles nsis --target x86_64-pc-windows-gnu --config "{\"version\":\"$VERSION\"}" \
    && mkdir /out && cp /src/target/installers/x86_64-pc-windows-gnu/release/bundle/nsis/*_"$VERSION"_*.exe /out/

FROM scratch AS windows-installers
COPY --from=windows-build /out /

# Android 14 or newer. The licences of the SDK of Google are accepted here: developer.android.com/studio/terms
FROM debian:trixie-slim AS android
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install --yes --no-install-recommends \
        build-essential ca-certificates curl openjdk-21-jdk-headless unzip \
    && rm -rf /var/lib/apt/lists/*
COPY --from=tools /usr/local /usr/local
ENV RUSTUP_HOME=/rust/rustup ANDROID_HOME=/sdk NDK_HOME=/sdk/ndk/28.2.13676358 \
    PATH=/rust/cargo/bin:/sdk/cmdline-tools/latest/bin:/sdk/platform-tools:$PATH
RUN curl -sSf https://sh.rustup.rs | CARGO_HOME=/rust/cargo sh -s -- -y --profile minimal \
        --default-toolchain 1.101.0 --target aarch64-linux-android,x86_64-linux-android
RUN curl -sSfo /tmp/tools.zip https://dl.google.com/android/repository/commandlinetools-linux-13114758_latest.zip \
    && mkdir -p /sdk/cmdline-tools && unzip -q /tmp/tools.zip -d /sdk/cmdline-tools \
    && mv /sdk/cmdline-tools/cmdline-tools /sdk/cmdline-tools/latest && rm /tmp/tools.zip \
    && yes | sdkmanager --licenses > /dev/null \
    && sdkmanager --install platform-tools "ndk;28.2.13676358" > /dev/null \
    && sdkmanager --install "platforms;android-37.0" "build-tools;36.0.0" > /dev/null
# The one of Tauri itself
RUN sdkmanager --install "platforms;android-36" > /dev/null
ENV CARGO_HOME=/src/target/installers/registry CARGO_TARGET_DIR=/src/target/installers \
    GRADLE_USER_HOME=/src/target/installers/gradle ANDROID_USER_HOME=/src/target/installers/android HOME=/tmp
WORKDIR /src/app

# The project of Android is generated each time: what is ours is in native/android, and Tauri joins them
FROM android AS android-build
ARG VERSION
ARG VITRAL_URL=https://vitral.litline.dev
ARG JOBS=3
COPY . /src
# Gradle and Kotlin, in one process of 1.5 GB: with 2 GB for each one they do not fit in the 4 GB of the BuildKit of the
# cluster. The file of the user goes before the one of the project
RUN --mount=type=cache,id=vitral-app-android,target=/src/target \
    export CARGO_BUILD_JOBS="$JOBS" VITRAL_URL="$VITRAL_URL" \
    && mkdir -p "$GRADLE_USER_HOME" \
    && printf '%s\n' 'org.gradle.jvmargs=-Xmx1536m -Dfile.encoding=UTF-8' org.gradle.workers.max=2 \
        kotlin.compiler.execution.strategy=in-process > "$GRADLE_USER_HOME/gradle.properties" \
    && tauri android init --ci --skip-targets-install \
    && tauri icon icons/android/icon.json --output /tmp/icons > /dev/null \
    && cp -r /tmp/icons/android/* gen/android/app/src/main/res/ \
    && tauri android build --ci --apk --target aarch64 --config "{\"version\":\"$VERSION\"}" \
    && cp gen/android/app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk /unsigned.apk

# On its own, so that nothing of what is compiled above can see the key. A secret is not kept in any layer
FROM android AS android-sign
ARG VERSION
COPY --from=android-build /unsigned.apk /
RUN --mount=type=secret,id=android_key,required=true --mount=type=secret,id=android_pass,required=true \
    mkdir /out && /sdk/build-tools/36.0.0/apksigner sign --ks /run/secrets/android_key \
        --ks-pass file:/run/secrets/android_pass --v4-signing-enabled false \
        --out "/out/Vitral_${VERSION}_arm64.apk" /unsigned.apk

FROM scratch AS android-installers
COPY --from=android-sign /out /
