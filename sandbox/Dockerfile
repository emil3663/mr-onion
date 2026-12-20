# syntax=docker/dockerfile:1
# Phase 45 (TFP-228, Decision 2): the image model-written tests run in. It's Microsoft's Playwright image, pinned to
# the version package-lock.json resolves for @playwright/test and to its digest, with that same @playwright/test
# installed at /sandbox. The image carries the browsers but not the package, and a spec imports '@playwright/test'.
# Installing it here means no part of the repo (node_modules included) is mounted into the container.
#
# Built on first use by src/lib/sandbox/image.ts, which passes every build argument from its own constants:
# src/lib/sandbox/sandbox.test.ts fails if they, this folder's lockfile and the repo's disagree, so a Playwright
# upgrade moves the pin in the same commit. Ubuntu 26.04 ("resolute"), as in Mr Onion's own image and CI.
#
# TFP-321 (D83): the Node is Mr Onion's own image's pin (the main Dockerfile's NODE_IMAGE), copied over the base image's
# /usr/bin/node, which lags Node's security releases, with that release's npm in place of the base's. The model-written
# tests and the proxy both run on it. dpkg still lists the base's nodejs package, whose files these replace.
ARG NODE_IMAGE
ARG BASE_IMAGE
FROM ${NODE_IMAGE} AS node

FROM ${BASE_IMAGE}
ARG PLAYWRIGHT_VERSION
ARG NODE_VERSION
COPY --from=node /usr/local/bin/node /usr/bin/node
RUN rm -rf /usr/lib/node_modules/npm
COPY --from=node /usr/local/lib/node_modules/npm /usr/lib/node_modules/npm
RUN test -n "$NODE_VERSION" && test "$(node --version)" = "v$NODE_VERSION" \
    || { echo "node is $(node --version), not the pinned v$NODE_VERSION" >&2; exit 1; }

WORKDIR /sandbox
# Exactly the repo's lockfile entries, integrity hashes included (scripts/sandbox/sync-lock.mjs writes these two files
# from it), through `npm ci`, with no install scripts: the browsers are already in the image, at
# PLAYWRIGHT_BROWSERS_PATH (/ms-playwright). The check after it fails the build if anything else resolved.
COPY package.json package-lock.json ./
RUN test -n "$PLAYWRIGHT_VERSION" \
    && npm ci --no-audit --no-fund --ignore-scripts \
    && node -e "for (const p of ['@playwright/test', 'playwright', 'playwright-core']) { const v = require(p + '/package.json').version; if (v !== process.env.PLAYWRIGHT_VERSION) { console.error(p + ' resolved ' + v); process.exit(1) } }" \
    && test "$(npx --no-install playwright --version)" = "Version $PLAYWRIGHT_VERSION" \
    && rm -rf /root/.npm /tmp/* \
    && mkdir -p /sandbox/specs /sandbox/out

# TFP-229: the run's proxy, which runs from this same pinned image in a container of its own (src/lib/sandbox/sandbox.ts,
# sandboxProxyArgs). Node's own modules only; image.ts's tag hashes both files, so a change builds a new image.
COPY addresses.mjs connect-retry.mjs connection-log.mjs proxy.mjs /sandbox/proxy/

# Never root. The run passes --user too (the image's pwuser, or the host's own user on Linux so the output folder
# stays writable), and a read-only root filesystem.
USER pwuser
ENV HOME=/tmp
# A sandbox run replaces this with `timeout -s KILL <limit>` around the same command (src/lib/sandbox/sandbox.ts).
ENTRYPOINT ["/sandbox/node_modules/.bin/playwright", "test"]
