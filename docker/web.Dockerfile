# syntax=docker/dockerfile:1
#
# Cronhaus dashboard image.
#
# The API base URL is a build-time argument because Next inlines public env vars
# into the bundle; pointing the dashboard at a different backend is therefore a
# rebuild, not a restart — which is the honest trade for a Next.js app.

FROM node:22-alpine AS build
WORKDIR /repo

# Declared so it reaches the build: Next inlines public env vars, and `--build-arg`
# without a matching ARG is silently dropped.
ARG NEXT_PUBLIC_API_URL=http://localhost:4000
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}

# The demo build switches on DEMO_MODE=true, and Docker forwards the caller's
# environment into the build — so anyone who ran `npm run build:demo` in the
# same shell would otherwise build a read-only dashboard image without ever
# being told. This image is the live one, so it says so explicitly rather than
# inheriting whatever the shell happened to have set.
ENV DEMO_MODE=

COPY package.json package-lock.json ./
COPY packages/core/package.json ./packages/core/
COPY apps/web/package.json ./apps/web/
RUN npm ci --workspace @cronhaus/core --workspace @cronhaus/web --include-workspace-root

COPY tsconfig.base.json ./
COPY packages/core ./packages/core
COPY apps/web ./apps/web
RUN npm run build -w @cronhaus/core && npm run build -w @cronhaus/web

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

WORKDIR /app
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/packages/core/dist ./packages/core/dist
COPY --from=build /repo/packages/core/package.json ./packages/core/
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static

EXPOSE 3000
USER node
CMD ["node", "apps/web/server.js"]