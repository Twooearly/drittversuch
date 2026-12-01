# syntax=docker/dockerfile:1
# Beide Bau-Stufen laufen auf der Architektur des Build-Rechners: ihr Ergebnis ist reines JavaScript
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY web/package.json web/
COPY server/package.json server/
RUN npm ci
COPY web web
RUN npm run build

FROM --platform=$BUILDPLATFORM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY web/package.json web/
COPY server/package.json server/
RUN npm ci --omit=dev -w server

FROM node:24-alpine
RUN apk add --no-cache ca-certificates tzdata
WORKDIR /app
ENV NODE_ENV=production TZ=Europe/Berlin HOST=0.0.0.0 PORT=8787 DATA_DIR=/data NAK_BIN=/usr/local/bin/nak WEB_DIR=/app/web/dist
# Das nak-Binary (statisch gebaut) liest das CIS aus und sieht jedes Passwort: fest auf einen Stand gepinnt (0.26.1).
# Aktualisieren: Änderungen im Repo ansehen, dann Digest ersetzen (docker buildx imagetools inspect ghcr.io/raindancer118/nak-api:VERSION)
COPY --from=ghcr.io/raindancer118/nak-api@sha256:067d8e6de847bd2108825a9f13cb773126efecda99bea13131a532a351d6d723 /usr/local/bin/nak /usr/local/bin/nak
COPY package.json ./
COPY server/package.json server/
COPY --from=deps /app/node_modules node_modules
COPY server/src server/src
COPY --from=build /app/web/dist web/dist
RUN install -d -o node -m 0700 /data
USER node
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO- http://127.0.0.1:8787/api/health || exit 1
CMD ["node", "server/src/index.ts"]
