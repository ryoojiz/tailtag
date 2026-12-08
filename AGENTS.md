# Tailtag — Agent Guide

## Scope

- Checkpoint 1 only: auth, projects, sheets, members, cameras, and storage abstraction. Upload/EXIF ingest, the culling grid, share links, and download workers are not implemented; the DB schema is ahead of the UI.
- There is no test suite or `test` script. The workspace currently has no `.git` directory.

## Commands

- `pnpm dev` — Vite dev server on port 3000.
- Verify with `pnpm check && pnpm typecheck && pnpm lint`. `pnpm check` is Prettier only; `pnpm format` runs Prettier plus ESLint fixes.
- After adding, renaming, or deleting a route, run `pnpm build` to regenerate `src/routeTree.gen.ts`. It is generated and read-only in VS Code; `pnpm generate-routes` is just an alias for the same build.
- DB: `pnpm db:generate` works without a database; `pnpm db:migrate`, `db:push`, and `db:seed` need Postgres. Migrations live in `drizzle/`; do not hand-edit `drizzle/meta`.
- Setup and demo credentials: see `README.md` and `.env.example`.

## Environment and storage

- `src/server/env.ts` validates env at import. `BETTER_AUTH_SECRET` must be at least 32 chars; `S3_BUCKET` is required only when `STORAGE_DRIVER=s3`.
- Default storage is local at `./.data/storage`; local reads use HMAC-signed `/api/storage/object` URLs. S3 uses presigned URLs.
- `scripts/seed.ts` is idempotent and creates demo accounts with Better Auth `hashPassword` plus a manual credential `account` row. Reuse that pattern for scripted users.

## Architecture

- Single-package pnpm app: TanStack Start + file router, React 19, Tailwind v4, Drizzle/Postgres, and Better Auth. `#/*` maps to `src/*`.
- Put DB access in `createServerFn` modules under `src/server/fns/`; expose client query options through `src/lib/queries.ts`. Never import `src/server/*` into routes or components.
- Project authorization: call `requireProjectAccess(projectId, capability?)` in every project server fn. Capabilities are derived in `src/lib/permissions.ts` from `project_members`; owner and admin always get full capabilities. Mutations also call `logActivity` like existing fns.
- Drizzle schema in `src/server/db/schema/` is the source of truth; shared UI DTOs live in `src/lib/types.ts`. Update schema, server selects/validators, and types together when adding a field or capability.
- Asset filter state is URL state defined by `assetSearchSchema` in `src/lib/search.ts`; preserve it through route `search`, not local component state.
- Project query keys are `['project', projectId, ...]`; reuse `src/lib/queries.ts` options and invalidate the specific sub-key after mutations.

## UI and style

- The app is intentionally dark-only: `<html className="dark">`. Tailwind v4 tokens are in `src/styles.css`; there is no separate Tailwind config.
- Use the checked-in Radix/shadcn-style primitives in `src/components/ui/`; do not pull in the shadcn CLI.
- Prettier uses no semicolons, single quotes, and trailing commas. ESLint enforces top-level `import type` and rejects unused values; run `pnpm format` instead of hand-tuning style.
- For single-row Drizzle lookups that need an existence check, use `.at(0)` instead of array destructuring; the `no-unnecessary-condition` lint rule otherwise rejects the guard.
- Project and sheet deletion require typed-name confirmation. Preserve that flow for destructive actions.
