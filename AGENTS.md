# AGENTS.md — Repository Rules

## Project Overview

Backend-only TypeScript monorepo: **Bun + Hono**.

- **Runtime**: Bun
- **Backend**: Hono (REST + WebSocket)
- **Database**: PostgreSQL + pgvector + Drizzle ORM
- **Queues**: Redis + BullMQ
- **AI**: OpenRouter, or on-device QVAC + llama.cpp (`IS_LOCAL=true`)
- **Monorepo**: Turbo
- **Linter/Formatter**: Biome (tabs, double quotes)

## Monorepo Structure

```
├── server/                 # Hono backend (see server/AGENTS.md)
├── shared/                 # Shared DTOs and response types
│   └── src/types/
├── cli/                    # eventmeshcc — npm CLI
├── scripts/
│   └── test.sh             # Dockerized test runner
├── docker-compose.yml      # Local stack: postgres + redis + api
├── docker-compose.test.yml # Ephemeral test DB (port 5433, tmpfs)
├── docker-compose.prod.yml # Production compose (Dokploy / Traefik)
├── Dockerfile              # Multi-stage: builds shared + server
├── turbo.json
├── biome.json
└── .env.example
```

## Workspace Dependencies & Build Order

```
shared  ←  server
shared  ←  cli
```

- **shared** — no dependencies. Built first (`tsc` → `shared/dist/`).
- **server** — depends on `shared`. Built second.
- **cli** — depends on `shared`. Built independently.

Turbo handles build order via `"dependsOn": ["^build"]`. The `postinstall` script runs `turbo build --filter=shared --filter=server` so types are available immediately after `bun install`.

## Global Rules

- **Language**: TypeScript everywhere (strict mode)
- **Formatting**: Biome — tabs for indentation, double quotes. Run `bun run format` before committing
- **No `any`**: Use proper types. `unknown` is acceptable where needed
- **Barrel exports**: Every directory with multiple exports should have an `index.ts`

### Shared (shared/)

- Only type definitions and constants
- No runtime code with side effects
- Types used by server and CLI (DTOs, API response shapes)
- **Import as `from "shared"`** (the package name), never `from "shared/dist"`
- DTOs use `string` for dates (ISO 8601), not `Date` objects — the server's `toDto()` helpers convert `Date` → `string` before sending

## Commands

| Command | Description |
|---|---|
| `bun run dev` | Start the API server (skips the CLI workspace) |
| `bun run build` | Build all workspaces |
| `bun run format` | Format code with Biome |
| `bun run lint` | Lint with Biome |
| `bun run type-check` | Type-check all workspaces |
| `bun run test` | Run tests (requires a running PostgreSQL) |
| `bun run test:docker` | Run tests with an isolated, ephemeral Docker DB |

## Testing

- **Always run tests via `bun run test:docker`** — this spins up an ephemeral Postgres container (port 5433, tmpfs-backed), runs all tests against it, and tears it down automatically. No manual DB setup needed.
- Tests are integration tests that hit real routes via `app.request()` against a real database.
- **Import the app from `server/src/app.ts`**, never from `server/src/index.ts`. The index file runs bootstrap side effects (DB connection check, migrations, `process.exit` on failure) that will crash the test runner.
- Each test file should run migrations in `beforeAll` via `runMigrations()` from `server/src/db/migrate`.
- Test files live co-located with their domain: `server/src/domains/<name>/tests/<name>.test.ts`
- **Every domain must have tests.** When adding a new domain, write tests for all route handlers in `tests/<name>.test.ts`.
- **Hit real external APIs in tests** — if a service calls a third-party API, tests should make real HTTP calls to that API, even if an API key is required. Pass keys via environment variables in the test runner. This catches real integration issues (auth, payload shape changes, rate limits) that mocks would hide.
- **Mocking is the last resort.** Do not mock databases, external APIs, or services unless there is no other option (e.g., a destructive action with no sandbox/test mode). If you think you need a mock, reconsider — prefer a real call first.

## Adding a New Domain (checklist)

1. Create `server/src/domains/<name>/` with `routes.ts`, `service.ts`, `types.ts`, `index.ts`, `tests/`
2. Add DB schema in `server/src/db/schema/<name>.ts`, export from `schema/index.ts`
3. Run `bun run db:generate && bun run db:migrate`
4. Register routes in `server/src/app.ts` via `.route()`
5. Add shared DTOs in `shared/src/types/` — use `string` for dates, match the shape returned by routes
6. Update OpenAPI spec in `server/src/docs/openapi.ts`
7. Write tests in `server/src/domains/<name>/tests/<name>.test.ts`, run `bun run test:docker`
