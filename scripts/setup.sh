#!/usr/bin/env bash

set -euo pipefail

bump_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$bump_root"

for bump_command in docker openssl curl; do
  if ! command -v "$bump_command" >/dev/null 2>&1; then
    echo "Missing required command: $bump_command" >&2
    exit 1
  fi
done

if ! docker compose version >/dev/null 2>&1; then
  echo "Docker Compose is required. Install or start Docker Desktop and try again." >&2
  exit 1
fi

bump_created_env=0
bump_admin_password=""
bump_mcp_api_key=""

if [[ ! -f .env ]]; then
  bump_admin_password="$(openssl rand -hex 12)"
  bump_session_secret="$(openssl rand -hex 32)"
  bump_mcp_api_key="$(openssl rand -hex 32)"
  bump_env_tmp="$(mktemp "${TMPDIR:-/tmp}/bump-env.XXXXXX")"

  cleanup_bump_env() {
    if [[ -n "${bump_env_tmp:-}" && -f "$bump_env_tmp" ]]; then
      rm -f -- "$bump_env_tmp"
    fi
  }
  trap cleanup_bump_env EXIT

  while IFS= read -r bump_line || [[ -n "$bump_line" ]]; do
    case "$bump_line" in
      ADMIN_PASSWORD=*) printf 'ADMIN_PASSWORD=%s\n' "$bump_admin_password" ;;
      SESSION_SECRET=*) printf 'SESSION_SECRET=%s\n' "$bump_session_secret" ;;
      MCP_API_KEY=*) printf 'MCP_API_KEY=%s\n' "$bump_mcp_api_key" ;;
      *) printf '%s\n' "$bump_line" ;;
    esac
  done < .env.example > "$bump_env_tmp"

  mv "$bump_env_tmp" .env
  bump_env_tmp=""
  chmod 600 .env
  bump_created_env=1
else
  echo "Using existing .env configuration."
fi

bump_app_url="$(sed -n 's/^NEXT_PUBLIC_APP_URL=//p' .env | tail -n 1)"
bump_app_url="${bump_app_url:-http://localhost:3000}"
bump_app_url="${bump_app_url%\"}"
bump_app_url="${bump_app_url#\"}"

echo "Building and starting Bump at $bump_app_url ..."
docker compose up --build --detach

bump_ready=0
for ((bump_attempt = 0; bump_attempt < 60; bump_attempt++)); do
  if curl --fail --silent --show-error \
    "${bump_app_url%/}/api/health" >/dev/null 2>&1; then
    bump_ready=1
    break
  fi
  sleep 1
done

if [[ "$bump_ready" -ne 1 ]]; then
  echo "Bump did not become healthy. Run 'docker compose logs app migrate' for details." >&2
  docker compose ps
  exit 1
fi

echo
echo "Bump is ready:"
echo "  Changelog: $bump_app_url"
echo "  Admin:     ${bump_app_url%/}/admin"
echo "  MCP:       ${bump_app_url%/}/api/mcp"

if [[ "$bump_created_env" -eq 1 ]]; then
  echo
  echo "Generated local credentials (also saved in .env):"
  echo "  Admin password: $bump_admin_password"
  echo "  MCP API key:    $bump_mcp_api_key"
fi
