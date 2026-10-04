# syntax=docker/dockerfile:1
ARG NODE_IMAGE=node:26.10.0-alpine3.24

FROM ${NODE_IMAGE} AS build

# Corepack is no longer bundled with Node 25+, so install a pinned pnpm directly
RUN npm install -g pnpm@12.9.1

WORKDIR /app

# Install deps in their own layer so source-only changes don't trigger a reinstall
COPY service/package.json service/pnpm-lock.yaml service/pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --prod --frozen-lockfile

COPY service/src ./src

# Uses assets from build stage to reduce build size
FROM ${NODE_IMAGE}

# dumb-init: avoid zombie processes, handle signal forwarding
# sqlite: for poking at the PDS databases over `fly ssh console`
RUN apk add --no-cache dumb-init sqlite

ENTRYPOINT ["dumb-init", "--"]

WORKDIR /app
COPY --from=build /app /app

EXPOSE 3000
ENV PDS_PORT=3000
ENV NODE_ENV=production
# potential perf issues w/ io_uring (matches upstream bluesky-social/pds image)
ENV UV_USE_IO_URING=0

CMD ["node", "--enable-source-maps", "src/index.ts"]

LABEL org.opencontainers.image.source=https://github.com/likeandscribe/pds-fly
LABEL org.opencontainers.image.description="AT Protocol PDS"
LABEL org.opencontainers.image.licenses=MIT
