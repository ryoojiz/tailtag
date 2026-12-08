# Tailtag

Self-hosted event photography workspace for culling, collaboration, and client delivery. Dark-mode-first, project/sheet-based, with shared cull state across the team.

## Stack

- TanStack Start + TanStack Router (file-based routes, Zod-validated search params)
- TanStack Query for server state, TanStack Virtual for the culling grid
- React 19, TypeScript, Vite
- Tailwind CSS v4 with Radix UI primitives
- Drizzle ORM + PostgreSQL
- Better Auth (email/password, cookie sessions)
- Local filesystem or Cloudflare R2 (S3-compatible) object storage

## Prerequisites

- Node.js 22+
- pnpm 10+
- PostgreSQL 16+ (local or remote)
- `exiftool` and ImageMagick on the host — required by the ingest/processing pipeline and avatar/banner image normalization

## Setup

1. Install dependencies:

   ```bash
   pnpm install
   ```

2. Create your environment file:

   ```bash
   cp .env.example .env
   ```

3. Generate an auth secret and put it in `BETTER_AUTH_SECRET`:

   ```bash
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
   ```

   Set `SIGNUP_PASSWORD_KEY` in `.env` to a private value. New accounts can only
   be created when this key is entered on the signup form.

4. Create the database and point `DATABASE_URL` at it:

   ```sql
   CREATE DATABASE publica;
   ```

5. Apply the schema and seed demo data:

   ```bash
   pnpm db:migrate
   pnpm db:seed
   ```

   For rapid local iteration you can use `pnpm db:push` instead of `db:migrate`.

6. Start the dev server:

   ```bash
   pnpm dev
   ```

   App runs at http://localhost:3000.

## Demo accounts

`pnpm db:seed` is idempotent and creates:

| Role                      | Email                        | Password           |
| ------------------------- | ---------------------------- | ------------------ |
| Owner / global admin      | `demo@tailtag.local`         | `tailtag-demo-123` |
| Photographer collaborator | `photographer@tailtag.local` | `tailtag-demo-123` |

Override with `SEED_OWNER_EMAIL`, `SEED_PHOTOGRAPHER_EMAIL`, `SEED_PASSWORD`, or `SEED_PROJECT_NAME`.

## Storage

Selection happens entirely through environment variables.

**Local (default):**

```env
STORAGE_DRIVER=local
LOCAL_STORAGE_PATH=./.data/storage
```

Local reads are served through signed `/api/storage/object` URLs.

**Cloudflare R2:**

```env
STORAGE_DRIVER=r2
R2_ENDPOINT=https://404b645308758a7b5d4d9c3408f5c8c1.r2.cloudflarestorage.com
R2_BUCKET=tailtag-prod
R2_REGION=auto
R2_ACCESS_KEY_ID=...
R2_SECRET_ACCESS_KEY=...
```

The endpoint, bucket, and region above are the defaults, so only the credentials are strictly required when `STORAGE_DRIVER=r2`. Startup validation fails fast without them. R2 always uses the standard storage class; Glacier/Deep Archive classes are never requested. Large uploads use multipart presigned part URLs; smaller uploads use a presigned PUT. Configure the bucket CORS policy to allow `PUT` from your Tailtag `APP_URL` and expose the `ETag` response header for multipart completion. Lightbox previews use a signed same-origin read route so browser-side pixel inspection works without bucket CORS configuration. Worker concurrency is configurable with `WORKER_CONCURRENCY` (default `4`, maximum `32`).

Example bucket CORS policy (replace the origin with the exact scheme, hostname, and port used to open Tailtag):

```json
[
  {
    "AllowedOrigins": ["https://tailtag.example.com"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["Content-Type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

## Scripts

| Script             | Purpose                                            |
| ------------------ | -------------------------------------------------- |
| `pnpm dev`         | Dev server on port 3000                            |
| `pnpm build`       | Production build (also regenerates the route tree) |
| `pnpm preview`     | Preview the production build                       |
| `pnpm typecheck`   | `tsc --noEmit`                                     |
| `pnpm lint`        | ESLint                                             |
| `pnpm format`      | Prettier + ESLint fixes                            |
| `pnpm db:generate` | Generate Drizzle SQL migrations into `drizzle/`    |
| `pnpm db:migrate`  | Apply migrations                                   |
| `pnpm db:push`     | Push schema directly (local dev)                   |
| `pnpm db:studio`   | Drizzle Studio                                     |
| `pnpm db:seed`     | Seed demo users, project, sheets, and cameras      |

## What exists today

- Email/password auth with project-scoped roles and granular capability checks
- User settings: display name, default culling mode, custom avatar (R2/local)
- Dashboard with project cover banners and project cards
- Project overview: virtualized culling grid, filters, full-screen lightbox with click/keyboard navigation
- Project settings: name/description, cover banner, members, camera credits, share links
- Upload and EXIF ingest with derived `thumb.webp` / `preview.webp`
- Storage abstraction for local disk and Cloudflare R2 with signed reads and presigned uploads
- Full Drizzle schema for assets, uploads, annotations, share links, download jobs, and activity

## Not implemented yet

- UI for annotations and pin-drop comment threads (schema is in place)
- Download job workers (archives are generated on demand)
- Global admin tooling
