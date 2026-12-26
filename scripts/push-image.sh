#!/bin/sh
# Builds the image from what `npm run build` left, and pushes it to the registry of the cluster.
#   sh scripts/push-image.sh <version>
# Only for the pipeline (.forgejo/workflows/main.yml), which has `buildx` connected to BuildKit
set -eu
exec buildx build --platform linux/amd64,linux/arm64 \
    --build-arg "VERSION=$1" --build-arg "REVISION=$(git rev-parse HEAD)" \
    --tag "registry.xuty.dev/vitral:$1" --push .
