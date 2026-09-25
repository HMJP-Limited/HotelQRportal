FROM caddy:2.11.2-builder-alpine AS edge-builder
RUN xcaddy build \
  --with github.com/corazawaf/coraza-caddy/v2@v2.5.0 \
  --with github.com/mholt/caddy-ratelimit@5625512f24f6f59d6f64fb3aafe5eecff0b286db

FROM node:22.19-alpine AS builder
WORKDIR /app

RUN apk add --no-cache openssl
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate

COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm build

FROM node:22.19-alpine AS api
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache openssl
COPY --from=builder --chown=node:node /app /app
USER node
EXPOSE 3001
CMD ["node", "apps/api/dist/main.js"]

FROM node:22.19-alpine AS guest
WORKDIR /app
ENV NODE_ENV=production
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
COPY --from=builder --chown=node:node /app /app
USER node
EXPOSE 3000
CMD ["pnpm", "--filter", "@hotelqr/guest", "start"]

FROM caddy:2.11.2-alpine AS edge
COPY --from=edge-builder /usr/bin/caddy /usr/bin/caddy
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=builder /app/apps/staff/dist /srv/staff
COPY --from=builder /app/apps/superadmin/dist /srv/superadmin
