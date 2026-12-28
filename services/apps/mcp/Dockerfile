FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/mcp/package.json apps/mcp/package.json
COPY packages/client/package.json packages/client/package.json
COPY packages/core/package.json packages/core/package.json
RUN pnpm install --frozen-lockfile
COPY apps/mcp apps/mcp
COPY packages/client packages/client
COPY packages/core packages/core
RUN pnpm --filter @bordo/core build && pnpm --filter @bordo/client build && pnpm --filter @bordo/mcp build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production BORDO_URL=http://api:3300 BORDO_AGENT=bordo-mcp BORDO_HOST=mcp
COPY --from=build /app/apps/mcp/node_modules ./apps/mcp/node_modules
COPY --from=build /app/packages/client/node_modules ./packages/client/node_modules
COPY --from=build /app/packages/core/node_modules ./packages/core/node_modules
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/mcp/dist ./apps/mcp/dist
COPY --from=build /app/apps/mcp/package.json ./apps/mcp/package.json
COPY --from=build /app/packages/client/dist ./packages/client/dist
COPY --from=build /app/packages/client/package.json ./packages/client/package.json
COPY --from=build /app/packages/core/dist ./packages/core/dist
COPY --from=build /app/packages/core/package.json ./packages/core/package.json
CMD ["node", "apps/mcp/dist/index.js"]
