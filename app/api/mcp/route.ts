import {
  createMcpHandler,
  McpServer,
} from "@modelcontextprotocol/server";
import {
  getMcpCorsOrigin,
  validateMcpRequest,
  validateMcpRequestSource,
} from "@/lib/mcp/auth";
import { registerBumpMcpServer } from "@/lib/mcp/server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
export const runtime = "nodejs";

const MCP_CORS_METHODS = "GET, POST, OPTIONS";
const MCP_CORS_REQUEST_HEADERS = [
  "Accept",
  "Authorization",
  "Content-Type",
  "Last-Event-ID",
  "MCP-Protocol-Version",
  "MCP-Session-Id",
  "Mcp-Method",
  "Mcp-Name",
].join(", ");
const MCP_CORS_EXPOSE_HEADERS = "MCP-Session-Id, WWW-Authenticate";

const mcpHandler = createMcpHandler(
  () => {
    const server = new McpServer(
      {
        name: "bump-changelog",
        version: "0.1.0",
      },
      {
        instructions:
          "Manage the configured product's changelogs, connected GitHub repositories, changelog cursors, and public product settings. Read a changelog, repository, or product settings immediately before mutating it and pass its updatedAt value as expectedUpdatedAt. Destructive cursor, branch, disconnect, publish, and delete operations require explicit confirmation. Use list_changelog_candidates before starting asynchronous AI generation, then poll get_changelog_generation.",
      },
    );

    registerBumpMcpServer(server);
    return server;
  },
  {
    legacy: "stateless",
    responseMode: "auto",
  },
);

function appendVary(headers: Headers, names: string[]) {
  const values = (headers.get("Vary") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const existingNames = new Set(values.map((value) => value.toLowerCase()));

  for (const name of names) {
    if (!existingNames.has(name.toLowerCase())) {
      values.push(name);
      existingNames.add(name.toLowerCase());
    }
  }

  headers.set("Vary", values.join(", "));
}

function withMcpCors(
  request: Request,
  response: Response,
  { preflight = false }: { preflight?: boolean } = {},
) {
  const headers = new Headers(response.headers);
  const origin = getMcpCorsOrigin(request);

  headers.set("Cache-Control", "no-store");
  appendVary(
    headers,
    preflight
      ? [
          "Origin",
          "Access-Control-Request-Method",
          "Access-Control-Request-Headers",
        ]
      : ["Origin"],
  );

  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin);

    if (preflight && response.ok) {
      headers.set("Access-Control-Allow-Methods", MCP_CORS_METHODS);
      headers.set("Access-Control-Allow-Headers", MCP_CORS_REQUEST_HEADERS);
    } else if (!preflight) {
      headers.set("Access-Control-Expose-Headers", MCP_CORS_EXPOSE_HEADERS);
    }
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function handler(request: Request) {
  const rejection = validateMcpRequest(request);

  if (rejection) {
    return withMcpCors(request, rejection);
  }

  const response = await mcpHandler.fetch(request);
  return withMcpCors(request, response);
}

export function OPTIONS(request: Request) {
  const rejection = validateMcpRequestSource(request);

  if (rejection) {
    return withMcpCors(request, rejection, { preflight: true });
  }

  return withMcpCors(request, new Response(null, { status: 204 }), {
    preflight: true,
  });
}

export { handler as GET, handler as POST };
