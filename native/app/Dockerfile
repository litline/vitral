# Builds the installers of the app. It is only a tool: see scripts/build-app.sh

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
