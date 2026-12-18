#!/usr/bin/env bash
# Copy the speech-timing model and headless browser into deploy/build for the image.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p deploy/build
[ -d deploy/build/whisper-base.en ] || cp -rL ~/.cache/huggingface/hub/models--Systran--faster-whisper-base.en/snapshots/*/ deploy/build/whisper-base.en
[ -d deploy/build/chrome ] || cp -r /opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64 deploy/build/chrome
[ -f deploy/build/ca.crt ] || { [ -f /root/.ccr/ca-bundle.crt ] && cp /root/.ccr/ca-bundle.crt deploy/build/ca.crt || cp /etc/ssl/certs/ca-certificates.crt deploy/build/ca.crt; }

# Example stories that a fresh server starts with
rm -rf deploy/build/seed && mkdir -p deploy/build/seed
for d in data/projects/*/; do
  [ -f "$d/story.json" ] || continue
  id=$(basename "$d"); mkdir -p "deploy/build/seed/$id"
  for f in story.json timing.json narration.wav video.mp4 cover.jpg post.txt voice.key voice-input.json photos music-*; do
    [ -e "$d/$f" ] && cp -r "$d/$f" "deploy/build/seed/$id/" || true
  done
done
