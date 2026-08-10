# Bump

Bump is a self-hosted product changelog generator built with Next.js,
PostgreSQL, and Drizzle ORM. It turns shipped work from one or more GitHub
repositories into one clear, customer-facing changelog.

## Product principles

- **Simple by default.** Bump favors a clean, Vercel/Cursor-inspired style that
  is easy to use, scan, and read.
- **Powerful when needed.** Admin and developer tools expose repository ranges,
  source evidence, editable AI-generated drafts, migrations, and direct database
  inspection so you can bend Bump to your will.
- **Product-centered, not repository-centered.** Repositories are evidence
  sources for one product changelog; a single release can include work from any
  combination of connected repositories.
- **Predictable release notes.** Bump follows the release-note taxonomy from
  [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/): Added,
  Changed, Deprecated, Removed, Fixed, and Security.

## Run locally

### Prerequisites

- Node.js 24
- pnpm 11.20.0
- Docker with Docker Compose
- A GitHub account that can create and install a GitHub App
- An [OpenAI API key](https://platform.openai.com/api-keys)

### 1. Install Bump

```bash
git clone https://github.com/AlexanderWangY/bump.git
cd bump
corepack enable
corepack prepare pnpm@11.20.0 --activate
pnpm install --frozen-lockfile
cp .env.example .env
```

### 2. Create a GitHub App

Create a [new GitHub App](https://github.com/settings/apps/new) with these
settings:

- **Homepage URL:** `http://localhost:3000`
- **Setup URL:** `http://localhost:3000/admin/github/callback`
- **Request user authorization (OAuth) during installation:** off
- **Webhooks:** inactive
- **Redirect on update:** off
- **Repository permissions:** Contents `Read-only` and Pull requests
  `Read-only`; leave every other configurable permission at `No access`
- **Where can this GitHub App be installed?** Choose the account-only option for
  personal use, or any account if other organizations need to install it

After creating the app, note its **App ID** and generate a **private key**. Bump
does not need a client secret.

### 3. Configure `.env`

Open `.env` and set these values:

```dotenv
ADMIN_PASSWORD=choose-a-local-admin-password
SESSION_SECRET=paste-the-output-of-openssl-rand-base64-32
NEXT_PUBLIC_APP_URL=http://localhost:3000
MCP_API_KEY=paste-the-output-of-openssl-rand-hex-32

GITHUB_APP_ID=123456
GITHUB_PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY-----\n...\n-----END RSA PRIVATE KEY-----"

OPENAI_API_KEY=your-openai-api-key
```

Generate the session secret with:

```bash
openssl rand -base64 32
```

Generate the separate MCP API key with:

```bash
openssl rand -hex 32
```

Keep the GitHub private key on one quoted line with each original line break
replaced by `\n`. The database values and AI model already have local defaults.

### 4. Start the database and app

```bash
docker compose up db -d
pnpm db:migrate
pnpm dev
```

Open:

- Public changelog: [http://localhost:3000](http://localhost:3000)
- Admin: [http://localhost:3000/admin](http://localhost:3000/admin)
- Health check: [http://localhost:3000/api/health](http://localhost:3000/api/health)

Sign in to the admin with `ADMIN_PASSWORD`, choose **Connect GitHub
repository**, install the GitHub App, and select a repository. You can then
generate, edit, and publish your first product release.

Stop the app with `Ctrl+C`, then stop PostgreSQL with:

```bash
docker compose down
```

The `postgres_data` Docker volume keeps your local data between runs.

## Run everything in Docker

For a production-like local run, use port `3001` so it does not collide with a
host development server:

1. In `.env`, set `NEXT_PUBLIC_APP_URL=http://localhost:3001`.
2. Change the GitHub App Setup URL to
   `http://localhost:3001/admin/github/callback`.
3. Run:

```bash
docker compose up db -d
docker compose --profile tools run --rm --build tools pnpm db:migrate
docker compose up --build
```

Open [http://localhost:3001](http://localhost:3001). Use
`docker compose down` to stop the stack. To also reset the local database, run
`docker compose down --volumes`.

## How releases work

- Each installation starts with one product and can connect multiple GitHub
  repositories to it.
- New releases default to every repository with pending work. Repositories and
  exact base/head commits can be included, excluded, or adjusted before
  generation.
- An up-to-date repository can contribute a historical commit range without
  moving its saved changelog cursor.
- Generated drafts keep their repository ranges and source evidence. Every
  release item remains editable before publishing.
- Publishing advances only the included repository cursors. Later commits stay
  ready for the next release.
- Disconnecting a repository stops future collection without deleting product
  release history.

## Admin and developer tools

The admin at `/admin` manages connected repositories, tracked branches, exact
release ranges, AI-generated drafts, source evidence, editing, publishing, and
public branding. Open **Admin → Settings** to change the product and company
names, logo URL, changelog title and description, and public navigation links.
Branding changes are stored in PostgreSQL and appear without rebuilding the app.
Published releases are also available as JSON at `/api/releases` and RSS at
`/feed.xml`; `/api/health` checks both the app and its database connection.

### Agent access over MCP

Bump ships an authenticated [Model Context Protocol](https://modelcontextprotocol.io/)
server in the Next.js application. Once `MCP_API_KEY` contains at least 32 bytes,
MCP clients can connect to the Streamable HTTP endpoint at:

```text
http://localhost:3000/api/mcp
```

Use the Docker port instead (`http://localhost:3001/api/mcp`) when running the
full Compose profile. Send the key on every request as
`Authorization: Bearer <MCP_API_KEY>`. A typical remote-MCP client entry looks
like this; use your client's secret or environment-variable support instead of
committing the key:

```json
{
  "mcpServers": {
    "bump": {
      "type": "http",
      "url": "http://localhost:3000/api/mcp",
      "headers": {
        "Authorization": "Bearer replace-with-your-mcp-api-key"
      }
    }
  }
}
```

The server exposes these operations for the default product:

- `list_changelogs` and `get_changelog` read drafts, generation state, source
  evidence, and published releases.
- `create_changelog` creates a manual draft that remains editable in the admin
  UI.
- `update_changelog` saves a draft or published release. It uses the returned
  `updatedAt` timestamp to prevent an agent from overwriting a newer UI edit;
  supplying `items` replaces the complete ordered item list.
- `publish_changelog` makes a reviewed draft public. It requires explicit
  confirmation and preserves GitHub verification and repository-cursor checks
  for generated drafts.
- `delete_changelog` permanently removes a reviewed target after explicit
  confirmation. As in the UI, deleting a published release does not rewind
  repository cursors.

The endpoint stays disabled with HTTP 503 when `MCP_API_KEY` is missing or too
short. Browser-based MCP clients must also send an `Origin` matching
`NEXT_PUBLIC_APP_URL`; add other trusted origins as a comma-separated
`MCP_ALLOWED_ORIGINS` value. Non-browser MCP clients normally omit `Origin`.
The request hostname must also match `NEXT_PUBLIC_APP_URL`; if a reverse proxy
uses a different internal hostname, add it to the comma-separated
`MCP_ALLOWED_HOSTS` setting. Keep the MCP key separate from `ADMIN_PASSWORD`,
rotate it like any other administrator credential, and make sure a reverse
proxy preserves streaming responses and does not cache `/api/mcp`.

Useful development commands:

```bash
pnpm lint          # Lint the application
pnpm test          # Run unit and database integration tests
pnpm build         # Verify a production build
pnpm db:generate   # Generate a migration after editing db/schema.ts
pnpm db:migrate    # Apply committed migrations
pnpm db:studio     # Inspect and edit local data in Drizzle Studio
```

The test suite fails closed unless `TEST_DATABASE_URL` points to an already
migrated, disposable PostgreSQL database. Never point it at production. For
example, migrate that database with
`DATABASE_URL="$TEST_DATABASE_URL" pnpm db:migrate`, then run `pnpm test`.

Use migrations for setup: they create the schema and seed the required default
product. `db:push` only synchronizes table definitions and does not run that data
migration.

Existing deployments can keep their legacy `NEXT_PUBLIC_APP_NAME`,
`NEXT_PUBLIC_COMPANY_NAME`, `NEXT_PUBLIC_COMPANY_LOGO_URL`,
`NEXT_PUBLIC_CHANGELOG_TITLE`, `NEXT_PUBLIC_CHANGELOG_DESCRIPTION`,
`NEXT_PUBLIC_COMPANY_WEBSITE_URL`, `NEXT_PUBLIC_DOCS_URL`, and
`NEXT_PUBLIC_GITHUB_URL` values. Bump uses them as runtime fallback values until
branding is saved in **Admin → Settings** for the first time; that save makes
the database authoritative. These legacy values are no longer needed for new
installations. Operational configuration such as the app URL, GitHub App
settings, passwords, API keys, session secret, and database URL remains in
`.env`.

When upgrading an existing installation, apply the committed database
migrations before restarting the app. Non-Compose Docker deployments that
previously supplied branding with `docker build --build-arg` must pass those
legacy values to the running container instead (for example with `docker run -e`)
until they have opened **Admin → Settings** and saved the database-backed
values once.
