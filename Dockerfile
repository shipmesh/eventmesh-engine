# --- Stage 1: Install dependencies + build shared/server for postinstall ---
FROM oven/bun:1.2 AS deps

WORKDIR /app

COPY package.json bun.lock turbo.json tsconfig.json ./
COPY server/package.json server/tsconfig.json ./server/
COPY shared/package.json shared/tsconfig.json ./shared/

# Stubs — bun install requires all workspaces listed in package.json
COPY cli/package.json ./cli/

# postinstall needs source to build shared + server
COPY shared/src ./shared/src
COPY server/src ./server/src
COPY server/drizzle.config.ts ./server/

RUN bun install --frozen-lockfile

# --- Stage 2: Build server ---
FROM oven/bun:1.2 AS build

WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/shared/dist ./shared/dist
COPY --from=deps /app/server/dist ./server/dist

COPY . .

RUN bun run build:server

# --- Stage 3: API server ---
FROM oven/bun:1.2-slim AS api

WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules

COPY --from=build /app/server/src ./server/src
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/server/package.json ./server/
COPY --from=build /app/server/tsconfig.json ./server/
COPY --from=build /app/server/drizzle.config.ts ./server/
COPY --from=build /app/shared/dist ./shared/dist
COPY --from=build /app/shared/package.json ./shared/

COPY package.json turbo.json tsconfig.json ./

ENV NODE_ENV=production

CMD ["bun", "run", "server/src/index.ts"]
