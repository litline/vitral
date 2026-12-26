# Vitral: the web with its API, and the transfer service. One image, so both always have the same version:
#   node dist/vitral/server/server.mjs    web and API (by default)
#   node dist/transfer/main.mjs           transfer service
#
# Built from artifacts, after `npm run build`: the context only holds what `.dockerignore` lets in.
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

FROM node:24-alpine

ARG VERSION=0.0.0
# Commit it is built from
ARG REVISION=
LABEL org.opencontainers.image.title="vitral" \
      org.opencontainers.image.description="Files with tags, and folders that are rules over them" \
      org.opencontainers.image.source="https://github.com/xutyxd/vitral" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${REVISION}"

WORKDIR /app

COPY healthcheck.mjs ./healthcheck.mjs
COPY --from=webrtc /webrtc ./node_modules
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
