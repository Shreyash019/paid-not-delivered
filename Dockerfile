# One file, three images: api (also the worker), fake-provider and demo-web.
# Build one with: docker build --target api .

FROM node:24-alpine AS base
ENV CI=true NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
RUN npm install --global pnpm@12.30.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/demo-web/package.json apps/demo-web/
COPY apps/fake-provider/package.json apps/fake-provider/

FROM base AS build
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

# Only what each app needs to run, without test and build tools.
FROM base AS api-packages
RUN pnpm install --frozen-lockfile --prod --filter @pnd/api

FROM base AS fake-provider-packages
RUN pnpm install --frozen-lockfile --prod --filter @pnd/fake-provider

FROM base AS demo-web-packages
RUN pnpm install --frozen-lockfile --prod --filter @pnd/demo-web

FROM node:24-alpine AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
USER node

FROM runtime AS api
WORKDIR /app/apps/api
COPY --from=api-packages /app/node_modules /app/node_modules
COPY --from=api-packages /app/apps/api ./
COPY --from=build /app/apps/api/dist ./dist
CMD ["node", "dist/main.js"]

FROM runtime AS fake-provider
WORKDIR /app/apps/fake-provider
COPY --from=fake-provider-packages /app/node_modules /app/node_modules
COPY --from=fake-provider-packages /app/apps/fake-provider ./
COPY --from=build /app/apps/fake-provider/dist ./dist
CMD ["node", "dist/main.js"]

FROM runtime AS demo-web
WORKDIR /app/apps/demo-web
COPY --from=demo-web-packages /app/node_modules /app/node_modules
COPY --from=demo-web-packages /app/apps/demo-web ./
COPY --from=build /app/apps/demo-web/next.config.ts ./
COPY --from=build /app/apps/demo-web/.next ./.next
CMD ["node", "node_modules/next/dist/bin/next", "start", "-p", "3001"]
