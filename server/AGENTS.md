# Server — CLAUDE.md

## Structure

```
src/
├── app.ts              # Hono app definition (routes, middleware, static serving)
├── index.ts            # Entry point — imports app, runs bootstrap (DB check, migrations, server start)
├── client.ts           # Hono RPC client type export (consumed by `cli/`)
├── config/
│   └── env.ts          # Zod-validated environment variables
├── db/
│   ├── index.ts        # Drizzle DB instance + connection check
│   ├── migrate.ts      # Migration runner
│   ├── schema/         # Drizzle table definitions (one file per table)
│   └── migrations/     # Drizzle-generated SQL migrations
├── middlewares/         # Hono middlewares
│   ├── request-id.ts   # Adds x-request-id header
│   ├── logger.ts       # Request/response logging
│   └── error-handler.ts # Global error handler (Zod, HTTP, unknown)
├── domains/            # Business domains
│   └── <domain>/
│       ├── routes.ts   # Route handlers (thin — delegate to service)
│       ├── service.ts  # Business logic + DB access
│       ├── types.ts    # Zod validation schemas
│       ├── index.ts    # Barrel export
│       └── tests/      # Domain tests (*.test.ts)
├── docs/
│   └── openapi.ts      # OpenAPI 3.1 spec (serves Swagger UI at /docs)
└── lib/
    └── logger.ts       # Pino logger instance
```

## Rules

1. **Domain pattern**: All business logic lives in `domains/<domain>/`
   - `routes.ts` — Thin handlers. Parse input, call service, return response. No DB access
   - `service.ts` — Business logic. This is the only layer that talks to the DB
   - `types.ts` — Zod schemas for request validation
   - `tests/` — Co-located tests for the domain

2. **Route handlers** must:
   - Validate input with Zod schemas from `types.ts`
   - Call service functions for logic
   - Convert DB entities to DTOs via a `toDto()` helper (converts `Date` fields to ISO strings)
   - Return typed `ApiResponse<T>` from shared
   - Be registered in `app.ts` via `.route("/api/<name>", routes)`

3. **Service conventions**:
   - Services are plain objects with async methods (not classes)
   - Throw `HTTPException` from `hono/http-exception` for business errors (404 not found, 409 conflict, etc.)
   - The global error handler catches these and returns the appropriate status code
   - DB access only via the `db` instance from `db/index.ts`

4. **Zod schema naming**:
   - `create<Domain>Schema` — for POST body validation (e.g., `createUserSchema`)
   - `update<Domain>Schema` — for PATCH body validation, all fields optional (e.g., `updateUserSchema`)
   - `<domain>IdSchema` — for path parameter validation with `z.string().uuid()` (e.g., `userIdSchema`)

5. **Shared types**: Import as `from "shared"` (the workspace package name). Never `from "shared/dist"`.

6. **Database**:
   - Schemas in `db/schema/`, one file per table
   - Export all schemas from `db/schema/index.ts`
   - Export `User` (select type) and `NewUser` (insert type) from each schema file via `$inferSelect`/`$inferInsert`
   - Access DB only through the `db` instance from `db/index.ts`
   - Migrations: `bun run db:generate` then `bun run db:migrate`
   - Quick dev sync: `bun run db:push`

7. **Environment variables**: When adding a new env var, update **all four** places:
   - `server/src/config/env.ts` (Zod schema)
   - `.env.example`
   - `docker-compose.yml` (api service environment)
   - `docker-compose.prod.yml` (api service environment)

8. **Logging**: Use `logger` from `lib/logger.ts` (pino). Never `console.log`

9. **Error handling**: The global error handler in `middlewares/error-handler.ts` catches:
   - `ZodError` → 400 with validation details
   - `HTTPException` → appropriate status code
   - Unknown errors → 500

10. **OpenAPI**: Update `docs/openapi.ts` when adding/changing routes. Swagger UI at `/docs`

11. **App vs Index split**:
    - `app.ts` — Pure Hono app. No side effects. Safe to import in tests.
    - `index.ts` — Entry point. Runs `checkDatabaseConnection()`, `runMigrations()`, starts the server. Calls `process.exit(1)` on DB failure. **Never import this in tests.**

12. **RPC type export** (`client.ts`): Exports `AppType` and `hcWithType` so the CLI gets end-to-end type safety. When you add routes to `app.ts`, the RPC client automatically gets typed methods. No manual sync needed.

## Testing

- Run `bun run test:docker` from the repo root — spins up an ephemeral Postgres (port 5433, tmpfs), runs tests, tears down automatically
- Tests are integration tests using `app.request()` against a real database
- **Import from `app.ts`**, not `index.ts` — index has bootstrap side effects that crash the test runner
- Run migrations in `beforeAll`:
  ```ts
  import { beforeAll } from "bun:test";
  import { app } from "../../../app";
  import { runMigrations } from "../../../db/migrate";
  import type { ApiResponse } from "shared";

  beforeAll(async () => {
    await runMigrations();
  });
  ```
- Test files: `server/src/domains/<name>/tests/<name>.test.ts`
- **Every domain must have tests.** When adding a new domain, write tests for all route handlers.
- **Use real external APIs in tests** — if a service calls a third-party API, make real HTTP calls in tests. Pass API keys via environment variables. This catches real integration issues that mocks would hide.
- **Do not mock** databases, external APIs, or services. Mocking is the last resort, only acceptable when there is truly no alternative (e.g., a destructive action with no sandbox/test mode).

## Commands

| Command | Description |
|---|---|
| `bun run dev` | Start server with watch mode |
| `bun run build` | Compile TypeScript |
| `bun run test` | Run tests with Bun test runner (requires running DB) |
| `bun run db:generate` | Generate Drizzle migrations |
| `bun run db:migrate` | Run migrations |
| `bun run db:push` | Push schema directly (dev only) |
| `bun run db:studio` | Open Drizzle Studio GUI |
