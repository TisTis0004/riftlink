# syntax=docker/dockerfile:1

FROM node:22-alpine AS builder

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@10 --activate

# Copy workspace manifests first for optimal Docker layer caching
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/mobile/package.json ./apps/mobile/package.json
COPY apps/relay/package.json ./apps/relay/package.json
COPY apps/desktop-bridge/package.json ./apps/desktop-bridge/package.json

RUN pnpm install --frozen-lockfile

# Copy workspace source packages required for the relay and web PWA
COPY packages/shared ./packages/shared
COPY apps/mobile ./apps/mobile
COPY apps/relay ./apps/relay

# Typecheck/build shared package, build mobile PWA (dist-web), and verify relay types
RUN pnpm --filter @riftlink/shared build \
  && pnpm --filter @riftlink/mobile build:web \
  && pnpm --filter @riftlink/relay typecheck

# Prepare pruned production deployment for @riftlink/relay and bundle ESM entrypoint
RUN pnpm --filter @riftlink/relay --prod --legacy deploy /prod/relay \
  && pnpm --filter @riftlink/desktop-bridge exec esbuild \
    /app/apps/relay/src/cli.ts \
    --bundle \
    --platform=node \
    --format=esm \
    --target=node22 \
    --banner:js="import { createRequire as __riftlinkCreateRequire } from 'node:module'; const require = __riftlinkCreateRequire(import.meta.url);" \
    --external:ws \
    --outfile=/prod/relay/dist/cli.mjs

FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8787
ENV STATIC_DIR=/app/apps/mobile/dist-web

COPY --from=builder --chown=node:node /prod/relay /app/apps/relay
COPY --from=builder --chown=node:node /app/apps/mobile/dist-web /app/apps/mobile/dist-web

USER node

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8787/healthz || exit 1

CMD ["node", "/app/apps/relay/dist/cli.mjs"]
