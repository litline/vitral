#!/bin/sh
# Builds the image from what `npm run build` left, and pushes it: to the registry of the cluster, or to REPOSITORY.
#   sh scripts/push-image.sh <version> [another tag]
# Only for the pipelines. In the one of Forgejo, `buildx` is alone and connected to BuildKit. In GitHub, BUILDX is
# `docker buildx`
set -eu
IMAGE="${REPOSITORY:-registry.xuty.dev}/vitral"
# shellcheck disable=SC2086 # BUILDX can be two words
exec ${BUILDX:-buildx} build --platform linux/amd64,linux/arm64 \
    --build-arg "VERSION=$1" --build-arg "REVISION=$(git rev-parse HEAD)" \
    --tag "$IMAGE:$1" ${2:+--tag "$IMAGE:$2"} --push .
