# StoryMaps web app: Node server + Remotion renderer + Python voice engine.
FROM node:22-bookworm-slim AS node
FROM ubuntu:24.04
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx
ENV DEBIAN_FRONTEND=noninteractive

# Build-time proxy settings (only used while building in a proxied sandbox).
ARG HTTPS_PROXY
ARG HTTP_PROXY
ARG BUILD_CA=deploy/build/ca.crt
COPY ${BUILD_CA} /usr/local/share/ca-certificates/build-ca.crt
# apt over https, trusting the build CA until ca-certificates is installed
RUN mkdir -p /etc/ssl/certs && cp /usr/local/share/ca-certificates/build-ca.crt /etc/ssl/certs/ca-certificates.crt \
    && sed -i 's#http://#https://#g' /etc/apt/sources.list.d/ubuntu.sources

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates python3 python3-venv ffmpeg \
      libnss3 libnspr4 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libdbus-1-3 \
      libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2t64 \
      libpango-1.0-0 libcairo2 libexpat1 fonts-liberation fonts-noto-color-emoji \
    && update-ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt \
    PIP_CERT=/etc/ssl/certs/ca-certificates.crt \
    REQUESTS_CA_BUNDLE=/etc/ssl/certs/ca-certificates.crt

WORKDIR /app

# Python voice engine
COPY voice/requirements.txt voice/requirements.txt
RUN python3 -m venv .venv && .venv/bin/pip install --no-cache-dir -r voice/requirements.txt

# Node dependencies
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# Models and the headless browser, staged by deploy/stage.sh
COPY models/kokoro-v1.0.onnx models/voices-v1.0.bin models/
COPY deploy/build/whisper-base.en /opt/whisper-base.en
COPY deploy/build/chrome /opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64

# App code
COPY tsconfig.json ./
COPY remotion remotion
COPY server server
COPY voice voice
COPY public public
COPY web web
COPY examples examples
COPY data/pronunciations.json data/pron-ok.json /app/seed/
COPY deploy/build/seed /app/seed/projects
ENV STORYMAPS_SEED=/app/seed/projects
RUN npx vite build web

ENV NODE_ENV=production PORT=8080 \
    REMOTION_BROWSER=/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell.real \
    STORYMAPS_WHISPER=/opt/whisper-base.en \
    STORYMAPS_DATA=/data \
    HF_HUB_OFFLINE=1
# Fresh install: start with the saved pronunciation list (storage restore overrides it)
RUN mkdir -p /data && cp /app/seed/*.json /data/ \
    && rm /usr/local/share/ca-certificates/build-ca.crt && update-ca-certificates --fresh >/dev/null
EXPOSE 8080
CMD ["npx", "tsx", "server/index.ts"]
