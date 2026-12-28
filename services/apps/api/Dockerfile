FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/mcp/package.json apps/mcp/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/hermes/package.json packages/hermes/package.json
COPY packages/client/package.json packages/client/package.json
RUN pnpm install --frozen-lockfile
COPY apps/api apps/api
COPY packages/core packages/core
COPY packages/hermes packages/hermes
COPY db db
RUN pnpm --filter @bordo/core build && pnpm --filter @bordo/hermes build && pnpm --filter @bordo/api build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3300
COPY --from=build /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/packages/core/node_modules ./packages/core/node_modules
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api/src ./apps/api/src
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/packages/core/dist ./packages/core/dist
COPY --from=build /app/packages/core/package.json ./packages/core/package.json
COPY --from=build /app/packages/hermes/dist ./packages/hermes/dist
COPY --from=build /app/packages/hermes/package.json ./packages/hermes/package.json
COPY --from=build /app/db/migrations ./db/migrations
CMD ["./node_modules/.bin/tsx", "apps/api/src/index.ts"]
