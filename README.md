# Bump

Self-hosted product changelog generator built with Next.js, PostgreSQL, and
Drizzle ORM. A Bump installation has one default product whose releases can
combine evidence from any selected set of connected repositories.

## Release model

- Connected repositories are code sources for one product changelog.
- Repositories with pending changes are selected by default when creating a
  release, and can be individually included or excluded. Each repository
  defaults to changes after its saved cursor through the current generation
  checkpoint; both exact commit boundaries can be adjusted before generation.
- A generated draft stores an immutable base/head range for every selected
  repository and keeps generated release items linked to their GitHub evidence.
- Publishing advances only the included repository cursors. Changes that land
  after generation remain available for the next release.
- Disconnecting a repository removes it from future drafts without deleting
  product release history.

## Run with Docker Compose

The Compose stack runs both the production Next.js application and PostgreSQL:

```bash
docker compose up --build
```

Open [http://localhost:3001](http://localhost:3001). The database-aware health
endpoint is available at [http://localhost:3001/api/health](http://localhost:3001/api/health).

PostgreSQL data is stored in the `postgres_data` Docker volume. Stop the stack
without deleting data:

```bash
docker compose down
```

To also delete the local database volume:

```bash
docker compose down --volumes
```

The credentials in `compose.yaml` are development defaults. Set
`POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_PORT`, and
`APP_PORT` in a local `.env` file before using the stack outside local development.

## Local development

Start only PostgreSQL in Docker:

```bash
docker compose up db -d
cp .env.example .env.local
pnpm dev
```

The local app uses `DATABASE_URL` from `.env.local`.

## Branding configuration

Copy `.env.example` to `.env` (Docker Compose) or `.env.local` (local
development), then customize the `NEXT_PUBLIC_*` values to brand the site.
These values control the app and company names, logo, changelog copy, metadata,
RSS feed, and public navigation links.

Next.js includes `NEXT_PUBLIC_*` values in the browser bundle at build time.
They are intentionally public and must be present when `pnpm build` or
`docker compose build` runs. Passwords, the session secret, database URL, and
GitHub private key do not use this prefix and remain server-only.

## Drizzle

After changing the exported PostgreSQL table definitions in `db/schema.ts`,
generate and apply a migration:

```bash
pnpm db:generate
pnpm db:migrate
```

Other available commands:

```bash
pnpm db:push
pnpm db:studio
```

To run Drizzle entirely through Docker, use the optional tools service. Its
bind mount keeps generated migration files in the repository:

```bash
docker compose --profile tools run --rm tools pnpm db:generate
docker compose --profile tools run --rm tools pnpm db:migrate
```

The schema contains products, repositories, product releases, per-release
repository ranges, normalized release sources, individually editable release
items, and their source links.
