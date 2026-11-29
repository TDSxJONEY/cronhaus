# syntax=docker/dockerfile:1
#
# Cronhaus API image: Fastify server, scheduler ticker, and worker pool in one
# Node process (v0.1 is deliberately single-process — the processes share a
# database, not a coordinator).
#
# Multi-stage so the shipped image carries no TypeScript toolchain: the builder
# compiles, the runtime only runs.

# ---- build -------------------------------------------------------------
FROM node:22-alpine AS build
WORKDIR /repo

# Dependencies first: the lockfile changes far less often than the source, so
# this layer stays cached across builds.
COPY package.json package-lock.json ./
COPY packages/core/package.json ./packages/core/
COPY apps/api/package.json ./apps/api/
RUN npm ci --workspace @cronhaus/core --workspace @cronhaus/api --include-workspace-root

COPY tsconfig.base.json ./
COPY packages/core ./packages/core
COPY migrations ./migrations
COPY apps/api ./apps/api
RUN npm run build -w @cronhaus/core && npm run build -w @cronhaus/api

# ---- runtime -----------------------------------------------------------
FROM node:22-alpine AS runtime
ENV NODE_ENV=production

# The API listens here by default; the database comes from compose or .env.
ENV PORT=4000
ENV HOST=0.0.0.0
ENV DATABASE_URL=postgres://cronhaus:cronhaus@postgres:5432/cronhaus

WORKDIR /app
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/packages/core/dist ./packages/core/dist
COPY --from=build /repo/packages/core/package.json ./packages/core/
COPY --from=build /repo/apps/api/dist ./apps/api/dist
COPY --from=build /repo/apps/api/package.json ./apps/api/
COPY --from=build /repo/migrations ./migrations
COPY package.json ./

# Both a human reading `docker run` and the healthcheck need to know where the
# API answers.
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

USER node
CMD ["node", "apps/api/dist/start.js"]