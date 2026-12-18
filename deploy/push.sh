#!/usr/bin/env bash
# Build the app image and upload it to Cloudflare, then deploy the Worker.
# Usage: deploy/push.sh v2   (then set the same tag in deploy/worker/wrangler.jsonc)
set -euo pipefail
cd "$(dirname "$0")/.."
TAG=${1:?give a new tag, e.g. v2}
bash deploy/stage.sh
docker build --network host ${HTTPS_PROXY:+--build-arg HTTPS_PROXY=$HTTPS_PROXY --build-arg HTTP_PROXY=$HTTPS_PROXY} -t storymaps:$TAG .
cd deploy/worker && npx wrangler containers push storymaps:$TAG
sed -i -E "s#(storymaps):v[0-9]+#\1:$TAG#" wrangler.jsonc
npx wrangler deploy
