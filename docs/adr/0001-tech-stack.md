# ADR 0001: Tech stack

Date: 2026-12-19 · Status: accepted

## Decision

- **TypeScript everywhere**, ES modules, one monorepo with **npm workspaces**.
- **API: NestJS 12.** Clear module structure as the code grows. Compiled with
  `tsc` (TypeScript 6) because NestJS dependency injection needs decorator metadata.
- **Database: PostgreSQL 17 + Prisma 7** with the `pg` driver adapter. Prisma 7 has no native query
  engine, so images stay small and there are no platform binaries to match.
- **Console: Next.js 16 + Tailwind CSS 4.** Server actions handle sign-in; the API token lives in an
  HTTP-only cookie and never reaches browser JavaScript.
- **Passwords: Argon2id** (`argon2` package). **Sessions: signed JWTs**, 8 hours.
- **Pub/sub between API instances: Valkey.** It is the BSD-licensed fork of Redis; Redis
  moved away from a plain permissive license in 2024.
- **Licenses:** every dependency must be permissive. `scripts/check-licenses.mjs` enforces this in CI.

## Also decided

- **npm workspaces instead of pnpm + Turborepo.** npm ships with Node, so contributors install
  nothing extra. Add Turborepo if builds get slow.
- **npm 11 blocks dependency install scripts by default.** The root `package.json` `allowScripts`
  field approves four reviewed packages: `argon2` (native binary), `prisma` and `@prisma/engines`
  (migration engine), and `esbuild` (used by `tsx`). Review any new entry before approving it.

## Consequences

- Case numbers come from a database trigger, so cases created by any code path are numbered
  consistently. App code must never set `case_number`.
- The migration that creates the trigger is hand-edited SQL appended to Prisma's generated SQL.
  New migrations are generated normally with `npm run db:migrate`.
