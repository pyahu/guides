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

FROM ${NODE}
ARG APP
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build /app/${APP}/.next/standalone /app/
WORKDIR /app/${APP}
USER node
EXPOSE 3000
CMD ["node", "server.js"]
