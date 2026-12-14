# SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
# SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
# Multi-Stage Offline-Capable Compile Server Image (Node 22 LTS + K-Comp AVR v2 Board Package + Optional ESP32-S3 + Core Prewarm)

FROM node:22-bookworm-slim AS toolchain-builder

ARG ARDUINO_CLI_VERSION=1.1.1
# Declarative toolchain group selector (reads toolchains[] from generated boards.json — 0 Dockerfile edits per new board).
# Examples: INSTALL_GROUPS=all (default) | INSTALL_GROUPS=avr | INSTALL_GROUPS=avr,tiny | INSTALL_GROUPS=avr,esp32
ARG INSTALL_GROUPS=all
# Optional overrides for staging K-Comp AVR releases or legacy single-flag invocations
ARG KCOMP_INDEX_URL=
ARG KCOMP_AVR_VERSION=
ARG INSTALL_ESP32_CORE=true

ENV DEBIAN_FRONTEND=noninteractive \
    ARDUINO_DIRECTORIES_DATA=/opt/kcomp-cli/data \
    ARDUINO_DIRECTORIES_DOWNLOADS=/tmp/cli-downloads \
    ARDUINO_DIRECTORIES_USER=/opt/kcomp-cli/user \
    ARDUINO_UPDATER_ENABLE_NOTIFICATION=false \
    ARDUINO_METRICS_ENABLED=false

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates \
      curl \
      python3 \
      python3-serial \
      tar \
      xz-utils \
    && rm -rf /var/lib/apt/lists/*

# 1. Install pinned arduino-cli binary (amd64 / arm64)
RUN ARCH="$(dpkg --print-architecture)" \
    && case "$ARCH" in \
         amd64) CLI_ARCH="Linux_64bit" ;; \
         arm64) CLI_ARCH="Linux_ARM64" ;; \
         *) echo "Unsupported arch: $ARCH" >&2; exit 1 ;; \
       esac \
    && curl -fsSL "https://downloads.arduino.cc/arduino-cli/arduino-cli_${ARDUINO_CLI_VERSION}_${CLI_ARCH}.tar.gz" \
       -o /tmp/arduino-cli.tar.gz \
    && tar -xzf /tmp/arduino-cli.tar.gz -C /usr/local/bin arduino-cli \
    && chmod +x /usr/local/bin/arduino-cli \
    && rm -f /tmp/arduino-cli.tar.gz \
    && mkdir -p /opt/kcomp-cli/data /opt/kcomp-cli/user/libraries /opt/kcomp-cli/prewarm-cache /opt/kcomp-cli/firmware

# 2. Copy declarative boards.json + service scripts & install selected toolchain groups
WORKDIR /app
COPY package.json boards.json config.mjs install-toolchains.mjs prewarm.mjs ./

RUN INSTALL_GROUPS="${INSTALL_GROUPS}" \
    INSTALL_ESP32_CORE="${INSTALL_ESP32_CORE}" \
    KCOMP_INDEX_URL="${KCOMP_INDEX_URL}" \
    KCOMP_AVR_VERSION="${KCOMP_AVR_VERSION}" \
    FIRMWARE_CACHE_DIR=/opt/kcomp-cli/firmware \
    node install-toolchains.mjs \
    && rm -rf /tmp/cli-downloads

# 3. Prewarm core build caches declaratively for every installed board in boards.json
RUN CORE_CACHE_DIR=/opt/kcomp-cli/prewarm-cache \
    ARDUINO_DATA_DIR=/opt/kcomp-cli/data \
    ARDUINO_USER_DIR=/opt/kcomp-cli/user \
    LIBRARIES_HASH_FILE=/opt/kcomp-cli/.libraries-hash \
    node prewarm.mjs

# ---------------------------------------------------------------------------
# Stage 2: Lean Hardened Runtime Image (Zero External npm Packages, Non-Root)
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS runtime

# Note: K-Comp service wrapper (/app/*.mjs) is PolyForm-Noncommercial-1.0.0; locally fetched upstream
# toolchains and cores remain under their own licenses (GPL-3.0 / LGPL-2.1 / MIT / Apache-2.0 — see THIRD_PARTY_LICENSES.md).
LABEL org.opencontainers.image.title="K-Comp Compile Server (Local Build)" \
      org.opencontainers.image.description="Local zero-dependency HTTP compile server for K-Comp Configurator (ATmega328P via kcomp:avr & ESP32-S3)" \
      org.opencontainers.image.authors="Andreas Kucher" \
      org.opencontainers.image.source="https://github.com/andkuc/k-comp-configurator"

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates \
      python3 \
      python3-serial \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 kcomp \
    && useradd --uid 10001 --gid 10001 --shell /usr/sbin/nologin --create-home kcomp

COPY --from=toolchain-builder /usr/local/bin/arduino-cli /usr/local/bin/arduino-cli
COPY --from=toolchain-builder /opt/kcomp-cli /opt/kcomp-cli

WORKDIR /app
COPY package.json boards.json config.mjs queue-cache.mjs compiler-runner.mjs server.mjs ./

RUN mkdir -p /tmp/kcomp-builds /var/cache/kcomp-compile/core-cache \
    && chown -R kcomp:kcomp /var/cache/kcomp-compile /tmp/kcomp-builds \
    && chmod -R a+rX /opt/kcomp-cli /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    ARDUINO_CLI_BIN=/usr/local/bin/arduino-cli \
    ARDUINO_DATA_DIR=/opt/kcomp-cli/data \
    ARDUINO_USER_DIR=/opt/kcomp-cli/user \
    ARDUINO_DIRECTORIES_DOWNLOADS=/tmp/kcomp-builds/downloads \
    PREWARM_CACHE_DIR=/opt/kcomp-cli/prewarm-cache \
    FIRMWARE_CACHE_DIR=/opt/kcomp-cli/firmware \
    CORE_CACHE_DIR=/var/cache/kcomp-compile/core-cache \
    BUILD_ROOT_DIR=/tmp/kcomp-builds \
    LIBRARIES_HASH_FILE=/opt/kcomp-cli/.libraries-hash \
    MAX_CONCURRENT_BUILDS=2 \
    MAX_QUEUE_LENGTH=24 \
    MAX_CACHE_ENTRIES=128 \
    CORS_ORIGINS=*

USER kcomp
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8787/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "server.mjs"]
