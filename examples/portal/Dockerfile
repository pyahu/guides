# Build from the npm workspace root. APP is a registered workspace directory.
ARG NODE=node:24.22.3-trixie-slim@sha256:af02d57b57719b9657a45199a79264a9437940cd55b3c7b3fc99615654f124a0
FROM ${NODE} AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY . .
RUN --mount=type=cache,target=/root/.npm npm ci --no-fund --no-audit
ARG APP
ARG DEPLOYMENT_ID
RUN test -n "$DEPLOYMENT_ID" && test -n "$APP" && npm run build -- "$APP"

FROM ${NODE} AS runtime
# Security patches until the pinned upstream base includes Debian's fixed zlib, zstd, glibc (CVE-2026-136270),
# OpenSSL (CVE-2026-107494, CVE-2026-124709) and shadow (CVE-2026-150246). Standalone needs no package manager.
RUN apt-get update \
    && apt-get install -y --no-install-recommends zlib1g=1:1.3.dfsg+really1.3.1-1+deb13u1 libzstd1=1.5.7+dfsg-1+deb13u1 \
       libc6=2.41-12+deb13u6 libc-bin=2.41-12+deb13u6 \
       libssl3t64=3.5.10-1~deb13u1 openssl-provider-legacy=3.5.10-1~deb13u1 \
       login.defs=1:4.17.5-0+deb13u1 passwd=1:4.17.5-0+deb13u1 \
    && rm -rf /var/lib/apt/lists/* /usr/local/lib/node_modules/npm /opt/yarn* \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/yarn /usr/local/bin/yarnpkg
ARG APP
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build /app/${APP}/.next/standalone /app/
WORKDIR /app/${APP}
USER node
EXPOSE 3000
CMD ["node", "server.js"]
