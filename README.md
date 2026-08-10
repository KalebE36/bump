# Bump

Bump is a self-hosted product changelog. Connect one or more GitHub
repositories, turn shipped work into editable AI-generated release notes, and
publish a clean public changelog. Bump also includes an authenticated MCP
server so agents can manage the same workflow.

## Two-minute setup with Docker

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or
Docker Engine with Compose), Git, OpenSSL, curl, and a Bash shell. On Windows,
run the commands from WSL or Git Bash.

```bash
git clone https://github.com/AlexanderWangY/bump.git
cd bump
./scripts/setup.sh
```

That single command:

1. creates `.env` and generates an admin password, session secret, and MCP API
   key;
2. starts PostgreSQL;
3. applies every database migration; and
4. builds and starts Bump on port **3000**.

The generated admin password and MCP key are printed once and saved in `.env`.
The app is immediately usable without GitHub or OpenAI credentials; add those
later when you want repository-backed AI generation.

| Service | URL |
| --- | --- |
| Public changelog | [http://localhost:3000](http://localhost:3000) |
| Admin | [http://localhost:3000/admin](http://localhost:3000/admin) |
| MCP endpoint | `http://localhost:3000/api/mcp` |
| Health check | [http://localhost:3000/api/health](http://localhost:3000/api/health) |

Useful Docker commands:

```bash
docker compose logs -f app       # Follow application logs
docker compose up --build -d     # Rebuild or restart after changing .env
docker compose down              # Stop Bump; keep its database
docker compose down --volumes    # Stop Bump and permanently reset local data
```

## Connect an MCP client

Bump exposes a Streamable HTTP MCP server at:

```text
http://localhost:3000/api/mcp
```

Copy `MCP_API_KEY` from `.env`. Configure your client with the URL above and an
`Authorization: Bearer <MCP_API_KEY>` header. For clients that use the common
`mcpServers` JSON format, the entry looks like this:

```json
{
  "mcpServers": {
    "bump": {
      "type": "http",
      "url": "http://localhost:3000/api/mcp",
      "headers": {
        "Authorization": "Bearer paste-your-mcp-api-key-here"
      }
    }
  }
}
```

For easy Codex support, add the following to `~/.codex/config.toml`, replacing
the placeholder with the `MCP_API_KEY` value from `.env`:

```toml
[mcp_servers.bump]
url = "http://localhost:3000/api/mcp"
http_headers = { Authorization = "Bearer <from the env>" }
```

Restart the MCP client after saving its configuration. A good first request is
“Show me the Bump product settings.” If the client supports environment-backed
secrets, use that instead of storing the key directly in its configuration.

### MCP capabilities

The MCP server exposes the complete day-to-day administration surface:

| Area | Tools |
| --- | --- |
| Changelogs | `list_changelogs`, `get_changelog`, `create_changelog`, `update_changelog`, `publish_changelog`, `delete_changelog` |
| AI generation | `list_changelog_candidates`, `get_repository_backlog`, `generate_changelog`, `get_changelog_generation` |
| Repositories | `list_repositories`, `get_repository`, `list_repository_branches`, `resolve_repository_ref`, `set_repository_branch`, `move_repository_cursor`, `disconnect_repository` |
| GitHub connections | `start_github_connection`, `list_github_installations`, `list_github_installation_repositories`, `connect_github_repository` |
| Product settings | `get_product_settings`, `update_product_settings` |

Read a changelog, repository, or product setting immediately before changing
it and pass its latest `updatedAt` value as `expectedUpdatedAt`. Bump rejects
stale writes. Publishing, deletion, generation, cursor changes, branch changes,
repository disconnection, and some connection operations require an explicit
confirmation or acknowledgement.

The MCP server cannot read or change deployment secrets. It returns HTTP 503
when `MCP_API_KEY` is absent or shorter than 32 bytes, and HTTP 401 when the
Bearer credential is wrong.

### MCP behind a reverse proxy

Set `NEXT_PUBLIC_APP_URL` to the public origin, including `https://`, and make
sure the proxy preserves streaming responses and does not cache `/api/mcp`.
Non-browser MCP clients normally omit `Origin`. For other routing topologies:

- `MCP_ALLOWED_HOSTS` accepts additional comma-separated hostnames when the
  proxy does not preserve the hostname from `NEXT_PUBLIC_APP_URL`.
- `MCP_ALLOWED_ORIGINS` accepts additional comma-separated browser origins.

Restart Bump after changing either value.

## Enable GitHub and AI generation

The public changelog, admin, manual releases, product settings, and MCP server
work immediately. Repository-backed release generation additionally needs a
GitHub App and an OpenAI API key.

### 1. Create a GitHub App

Open [GitHub → New GitHub App](https://github.com/settings/apps/new) and use:

| Setting | Value |
| --- | --- |
| Homepage URL | `http://localhost:3000` |
| Setup URL | `http://localhost:3000/admin/github/callback` |
| Request user authorization during installation | Off |
| Webhooks | Inactive |
| Repository permissions | Contents: Read-only; Pull requests: Read-only |

Choose whether the app can be installed only on your account or on any account.
After creating it, copy the **App ID** and generate a **private key**. A client
secret is not needed.

### 2. Add credentials

Set these values in `.env`:

```dotenv
GITHUB_APP_ID=123456
GITHUB_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----"
OPENAI_API_KEY=your-openai-api-key
```

Keep the GitHub private key on one quoted line and replace its original line
breaks with `\n`. The default AI model is `gpt-5.6-terra`; override it with
`OPENAI_MODEL` if needed.

Apply the changes:

```bash
docker compose up --build -d
```

Then sign in at [http://localhost:3000/admin](http://localhost:3000/admin),
choose **Connect GitHub repository**, install the GitHub App, and select a
repository.

## Run in local development

Requirements: Node.js 24, pnpm 11.20.0, and Docker.

```bash
corepack enable
corepack prepare pnpm@11.20.0 --activate
pnpm install --frozen-lockfile
cp .env.example .env
```

Fill at least `ADMIN_PASSWORD` and a 32-byte-or-longer `SESSION_SECRET` in
`.env`. Set `MCP_API_KEY` to 32 bytes or longer to enable MCP. Generate safe
values with `openssl rand -hex 32`.

```bash
docker compose up db -d
pnpm db:migrate
pnpm dev
```

The development server and its MCP endpoint also use port 3000. Stop Next.js
with `Ctrl+C`, then stop PostgreSQL with `docker compose down`.

## Configuration

| Variable | Required | Purpose / default |
| --- | --- | --- |
| `ADMIN_PASSWORD` | Yes | Password for `/admin` |
| `SESSION_SECRET` | Yes | At least 32 bytes; signs admin sessions |
| `NEXT_PUBLIC_APP_URL` | Yes in production | Public origin; `http://localhost:3000` locally |
| `MCP_API_KEY` | For MCP | At least 32 bytes; Bearer credential for `/api/mcp` |
| `DATABASE_URL` | Local development | PostgreSQL connection used outside Compose |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | No | Compose database settings; each defaults to `bump` |
| `APP_PORT` | No | Docker host port; defaults to `3000`; keep `NEXT_PUBLIC_APP_URL` in sync when overriding it |
| `GITHUB_APP_ID`, `GITHUB_PRIVATE_KEY` | For GitHub | Server credentials for the GitHub App |
| `NEXT_PUBLIC_GITHUB_APP_ID`, `NEXT_PUBLIC_GITHUB_APP_SLUG` | No | Optional client-side GitHub App metadata |
| `OPENAI_API_KEY` | For AI generation | OpenAI API credential |
| `OPENAI_MODEL` | No | Release generation model; defaults to `gpt-5.6-terra` |
| `MCP_ALLOWED_HOSTS`, `MCP_ALLOWED_ORIGINS` | No | Additional reverse-proxy/browser allowlists |
| `TEST_DATABASE_URL` | For integration tests | Separate, migrated, disposable PostgreSQL database |

Public branding is managed in **Admin → Settings** and stored in PostgreSQL; it
does not require a rebuild.

## How releases work

- One Bump product can use multiple GitHub repositories as evidence sources.
- A release can include any combination of repositories and exact base/head
  commit ranges.
- AI-generated drafts retain repository ranges and source evidence, and every
  release item remains editable before publishing.
- Publishing advances only the included repository cursors. Later commits stay
  ready for the next release.
- Release notes use the Keep a Changelog categories: Added, Changed,
  Deprecated, Removed, Fixed, and Security.

Published releases are also available as JSON at `/api/releases` and RSS at
`/feed.xml`.

## Maintenance and tests

```bash
pnpm lint          # Lint the application
pnpm build         # Verify a production build
pnpm test          # Run unit and database integration tests
pnpm db:generate   # Generate a migration after editing db/schema.ts
pnpm db:migrate    # Apply committed migrations
pnpm db:studio     # Inspect local data with Drizzle Studio
```

`pnpm test` fails closed unless `TEST_DATABASE_URL` points to an already
migrated, disposable database. Never point it at production:

```bash
DATABASE_URL="$TEST_DATABASE_URL" pnpm db:migrate
pnpm test
```

When upgrading Bump, pull the new image/source and run
`docker compose up --build -d`. The Compose migration service applies pending
migrations before the application starts. The `postgres_data` volume preserves
data across restarts.

## AI Tool Use

- Codex — ideation and programming.
