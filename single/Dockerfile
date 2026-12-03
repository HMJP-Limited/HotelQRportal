ARG NODE_VERSION=22.23.3
ARG ALPINE_VERSION=3.24
ARG CADDY_VERSION=2.11.9

FROM caddy:${CADDY_VERSION}-builder-alpine AS edge-builder
ENV GOTOOLCHAIN=go1.27.3
RUN xcaddy build \
  --with github.com/corazawaf/coraza-caddy/v2@v2.5.0 \
  --with github.com/mholt/caddy-ratelimit@5625512f24f6f59d6f64fb3aafe5eecff0b286db \
  --replace github.com/corazawaf/coraza/v3=github.com/corazawaf/coraza/v3@v3.8.1 \
  --replace github.com/go-jose/go-jose/v4=github.com/go-jose/go-jose/v4@v4.1.6 \
  --replace github.com/klauspost/compress=github.com/klauspost/compress@v1.18.7 \
  --replace golang.org/x/crypto=golang.org/x/crypto@v0.58.1-0.20261009181718-2f1f834330b2 \
  --replace golang.org/x/net=golang.org/x/net@v0.62.0 \
  --replace golang.org/x/text=golang.org/x/text@v0.41.0 \
  --replace github.com/go-chi/chi/v5=github.com/go-chi/chi/v5@v5.4.0 \
  --replace github.com/google/cel-go=github.com/google/cel-go@v0.29.0 \
  --replace go.opentelemetry.io/otel=go.opentelemetry.io/otel@v1.47.0 \
  --replace go.opentelemetry.io/otel/exporters/otlp/otlplog/otlploggrpc=go.opentelemetry.io/otel/exporters/otlp/otlplog/otlploggrpc@v0.23.0 \
  --replace go.opentelemetry.io/otel/exporters/otlp/otlptrace=go.opentelemetry.io/otel/exporters/otlp/otlptrace@v1.47.0 \
  --replace go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracegrpc=go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracegrpc@v1.47.0 \
  --replace go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracehttp=go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracehttp@v1.47.0 \
  --replace go.opentelemetry.io/otel/sdk=go.opentelemetry.io/otel/sdk@v1.47.0 \
  --replace go.opentelemetry.io/otel/sdk/log=go.opentelemetry.io/otel/sdk/log@v1.47.0 \
  --replace go.opentelemetry.io/otel/log=go.opentelemetry.io/otel/log@v1.47.0 \
  --replace go.opentelemetry.io/otel/metric=go.opentelemetry.io/otel/metric@v1.47.0 \
  --replace go.opentelemetry.io/otel/trace=go.opentelemetry.io/otel/trace@v1.47.0 \
  --replace go.opentelemetry.io/otel/sdk/metric=go.opentelemetry.io/otel/sdk/metric@v1.47.0 \
  --replace go.opentelemetry.io/otel/exporters/otlp/otlplog/otlploghttp=go.opentelemetry.io/otel/exporters/otlp/otlplog/otlploghttp@v0.23.0 \
  --replace go.opentelemetry.io/otel/exporters/stdout/stdoutlog=go.opentelemetry.io/otel/exporters/stdout/stdoutlog@v0.23.0 \
  --replace google.golang.org/grpc=google.golang.org/grpc@v1.83.2

FROM node:${NODE_VERSION}-alpine${ALPINE_VERSION} AS builder
WORKDIR /app

RUN apk upgrade --no-cache && apk add --no-cache openssl
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate

COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm exec turbo run build \
  --filter=@hotelqr/api \
  --filter=@hotelqr/guest \
  --filter=@hotelqr/staff \
  --filter=@hotelqr/superadmin
RUN pnpm --filter @hotelqr/api deploy --prod /out/apps/api \
  && node /out/apps/api/node_modules/prisma/build/index.js generate --schema /out/apps/api/prisma/schema.prisma \
  && cd /out/apps/api \
  && node --input-type=module -e 'import { PrismaClient } from "@prisma/client"; const client = new PrismaClient(); await client.$disconnect();' \
  && rm -rf \
    /out/apps/api/.dev-dist \
    /out/apps/api/coverage \
    /out/apps/api/scripts \
    /out/apps/api/src \
    /out/apps/api/*.config.ts \
    /out/apps/api/tsconfig*.json

FROM node:${NODE_VERSION}-alpine${ALPINE_VERSION} AS api
WORKDIR /app
ENV NODE_ENV=production
RUN apk upgrade --no-cache \
  && apk add --no-cache openssl \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
  && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/pnpm /usr/local/bin/pnpx
COPY --from=builder --chown=node:node /out /app
USER node
EXPOSE 3001
CMD ["node", "apps/api/dist/main.js"]

FROM node:${NODE_VERSION}-alpine${ALPINE_VERSION} AS guest
WORKDIR /app/apps/guest
ENV NODE_ENV=production
RUN apk upgrade --no-cache \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
  && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/pnpm /usr/local/bin/pnpx
COPY --from=builder --chown=node:node /app/apps/guest/.next/standalone /app
COPY --from=builder --chown=node:node /app/apps/guest/.next/static /app/apps/guest/.next/static
COPY --from=builder --chown=node:node /app/apps/guest/public /app/apps/guest/public
RUN rm -rf \
  /app/node_modules/.pnpm/@esbuild+* \
  /app/node_modules/.pnpm/esbuild@* \
  /app/node_modules/.pnpm/node_modules/esbuild
USER node
EXPOSE 3000
CMD ["node", "server.js"]

FROM caddy:${CADDY_VERSION}-alpine AS edge
RUN apk upgrade --no-cache
COPY --from=edge-builder /usr/bin/caddy /usr/bin/caddy
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=builder /app/apps/staff/dist /srv/staff
COPY --from=builder /app/apps/superadmin/dist /srv/superadmin
