# Vitral: the web with its API, and the transfer services. One image, so all of them have the same version:
#   node dist/vitral/server/server.mjs    web and API (by default)
#   node dist/transfer/main.mjs           transfer service of the browsers (WebRTC)
#   vitral-service                        transfer service of the app (QUIC), which is written in Rust
#
# Built from artifacts, after `npm run build`: the context only holds what `.dockerignore` lets in. Except the service in
# Rust, which is compiled here.
#   docker build -t vitral .

# The only dependency that is not inside the bundles: WebRTC, with a binary for each architecture. npm chooses it
# without emulating anything
FROM --platform=$BUILDPLATFORM node:24-alpine AS webrtc
ARG TARGETARCH
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund --os=linux --libc=musl \
        --cpu="$([ "$TARGETARCH" = arm64 ] && echo arm64 || echo x64)" \
    && mkdir -p /webrtc \
    && cp -r node_modules/node-datachannel node_modules/@node-datachannel node_modules/detect-libc /webrtc

# Both architectures at once, on the one of the machine: to emulate the other would take many times longer. Zig is what
# compiles the pieces in C, with the C library of Alpine inside of the program. It only runs again when `native` changes,
# and then the dependencies are already compiled
FROM --platform=$BUILDPLATFORM ghcr.io/rust-cross/cargo-zigbuild:0.23.4 AS quic
WORKDIR /build
RUN rustup target add x86_64-unknown-linux-musl aarch64-unknown-linux-musl
COPY native/Cargo.toml native/Cargo.lock ./
COPY native/protocol protocol
COPY native/client client
COPY native/service service
# The app is not in the image
RUN --mount=type=cache,id=vitral-quic-registry,target=/usr/local/cargo/registry \
    --mount=type=cache,id=vitral-quic-target,target=/build/target \
    sed -i 's/^members = .*/members = ["client", "protocol", "service"]/' Cargo.toml \
    && cargo zigbuild --release --package vitral-service \
        --target x86_64-unknown-linux-musl --target aarch64-unknown-linux-musl \
    && install -D target/x86_64-unknown-linux-musl/release/vitral-service /out/amd64/vitral-service \
    && install -D target/aarch64-unknown-linux-musl/release/vitral-service /out/arm64/vitral-service

FROM node:24-alpine

ARG TARGETARCH
ARG VERSION=0.0.0
# Commit it is built from
ARG REVISION=
LABEL org.opencontainers.image.title="vitral" \
      org.opencontainers.image.description="Files with tags, and folders that are rules over them" \
      org.opencontainers.image.source="https://github.com/litline/vitral" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${REVISION}"

WORKDIR /app

COPY healthcheck.mjs ./healthcheck.mjs
COPY --from=webrtc /webrtc ./node_modules
COPY --from=quic /out/${TARGETARCH}/vitral-service /usr/local/bin/vitral-service
COPY dist ./dist

# APP_VERSION is shown in every screen and, with the commit, in /health-check
ENV NODE_ENV=production \
    SERVER_PORT=4300 \
    INTERNAL_PORT=4301 \
    APP_VERSION=${VERSION} \
    APP_REVISION=${REVISION}

USER node

# 4301 is only for the transfer service: never publish it
EXPOSE 4300 4301

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["node", "healthcheck.mjs"]

CMD ["node", "dist/vitral/server/server.mjs"]
