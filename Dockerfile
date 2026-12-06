# syntax=docker/dockerfile:1
# Production image of the API only. The database is external (DATABASE_URL).
#
#   docker build -t karsys-api .
#   docker run --env-file .env -p 3000:3000 karsys-api
#
# Migrations are a release step, not part of the API start:
#   docker build --target migrate -t karsys-migrate .
#   docker run --rm -e DATABASE_URL=... karsys-migrate

ARG NODE_VERSION=26
ARG PNPM_VERSION=12.25.1

FROM node:${NODE_VERSION}-bookworm-slim AS base
ARG PNPM_VERSION
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
# Node 25+ no longer ships corepack.
RUN npm install -g pnpm@${PNPM_VERSION} && npm cache clean --force
WORKDIR /app

# All dependencies, Prisma engines and the generated client.
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml prisma.config.ts ./
COPY prisma ./prisma
# prisma.config.ts requires DATABASE_URL; generate does not connect, so a placeholder is enough.
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    DATABASE_URL=postgresql://build:build@localhost:5432/build pnpm install --frozen-lockfile

FROM deps AS build
COPY nest-cli.json tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN pnpm build

# Runtime dependencies only. The client is compiled into dist, so no install scripts are needed.
FROM base AS prod-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --ignore-scripts

# Applies pending migrations (prisma migrate deploy) and exits.
FROM deps AS migrate
ENV NODE_ENV=production
CMD ["pnpm", "exec", "prisma", "migrate", "deploy"]

FROM node:${NODE_VERSION}-bookworm-slim AS api
ENV NODE_ENV=production
ENV PORT=3000
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# node directly (not npm/pnpm) so SIGTERM reaches the app and the graceful shutdown runs.
CMD ["node", "dist/main.js"]
