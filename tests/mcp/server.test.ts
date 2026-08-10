import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OPTIONS, POST } from "../../app/api/mcp/route";

const API_KEY = "mcp_test_key_abcdefghijklmnopqrstuvwxyz";
const originalEnvironment = {
  MCP_API_KEY: process.env.MCP_API_KEY,
  MCP_ALLOWED_ORIGINS: process.env.MCP_ALLOWED_ORIGINS,
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
};

function mcpRequest(body: Record<string, unknown>, headers: HeadersInit = {}) {
  const requestHeaders = new Headers({
    Accept: "application/json, text/event-stream",
    Authorization: `Bearer ${API_KEY}`,
    "Content-Type": "application/json",
    Host: "bump.example",
    "MCP-Protocol-Version": "2025-11-25",
  });

  for (const [name, value] of new Headers(headers)) {
    requestHeaders.set(name, value);
  }

  return new Request("https://bump.example/api/mcp", {
    method: "POST",
    headers: requestHeaders,
    body: JSON.stringify(body),
  });
}

function corsPreflight(origin: string) {
  return new Request("https://bump.example/api/mcp", {
    method: "OPTIONS",
    headers: {
      Host: "bump.example",
      Origin: origin,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers":
        "authorization, content-type, mcp-method, mcp-name, mcp-protocol-version, mcp-session-id, last-event-id",
    },
  });
}

function commaSeparatedHeader(response: Response, name: string) {
  return (response.headers.get(name) ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
}

async function readJsonRpcResponse(response: Response) {
  const body = await response.text();

  if (response.headers.get("Content-Type")?.includes("text/event-stream")) {
    const data = body
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice("data:".length).trim())
      .filter(Boolean)
      .at(-1);

    if (!data) {
      throw new Error("MCP response did not contain an SSE data event");
    }

    return JSON.parse(data) as Record<string, unknown>;
  }

  return JSON.parse(body) as Record<string, unknown>;
}

beforeAll(() => {
  process.env.MCP_API_KEY = API_KEY;
  process.env.MCP_ALLOWED_ORIGINS = "https://developer.example";
  process.env.NEXT_PUBLIC_APP_URL = "https://bump.example";
});

afterAll(() => {
  for (const [name, value] of Object.entries(originalEnvironment)) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
});

describe("Bump MCP route", () => {
  it("answers allowlisted browser preflights without Bearer authentication", () => {
    const response = OPTIONS(corsPreflight("https://developer.example"));

    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://developer.example",
    );
    expect(response.headers.get("Access-Control-Allow-Methods")).toBe(
      "GET, POST, OPTIONS",
    );
    expect(
      commaSeparatedHeader(response, "Access-Control-Allow-Headers"),
    ).toEqual(
      expect.arrayContaining([
        "authorization",
        "content-type",
        "last-event-id",
        "mcp-method",
        "mcp-name",
        "mcp-protocol-version",
        "mcp-session-id",
      ]),
    );
    expect(commaSeparatedHeader(response, "Vary")).toEqual(
      expect.arrayContaining([
        "origin",
        "access-control-request-method",
        "access-control-request-headers",
      ]),
    );
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBeNull();
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("rejects browser preflights from an untrusted origin", async () => {
    const response = OPTIONS(corsPreflight("https://attacker.example"));

    expect(response.status).toBe(403);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(response.headers.get("Access-Control-Allow-Headers")).toBeNull();
    await expect(response.json()).resolves.toMatchObject({
      error: { code: -32003, message: "Forbidden" },
    });
  });

  it("completes the legacy-compatible initialize handshake", async () => {
    const response = await POST(
      mcpRequest({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: { name: "bump-test", version: "1.0.0" },
        },
      }),
    );
    const message = await readJsonRpcResponse(response);

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(message).toMatchObject({
      jsonrpc: "2.0",
      id: 1,
      result: {
        protocolVersion: "2025-11-25",
        serverInfo: { name: "bump-changelog", version: "0.1.0" },
      },
    });
  });

  it("adds exact-origin CORS headers to successful browser responses", async () => {
    const response = await POST(
      mcpRequest(
        {
          jsonrpc: "2.0",
          id: 3,
          method: "tools/list",
          params: {},
        },
        { Origin: "https://developer.example" },
      ),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://developer.example",
    );
    expect(
      commaSeparatedHeader(response, "Access-Control-Expose-Headers"),
    ).toEqual(expect.arrayContaining(["mcp-session-id", "www-authenticate"]));
    expect(commaSeparatedHeader(response, "Vary")).toContain("origin");
  });

  it("adds CORS headers to authentication errors for an allowed origin", async () => {
    const response = await POST(
      new Request("https://bump.example/api/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Host: "bump.example",
          Origin: "https://developer.example",
        },
        body: "{}",
      }),
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://developer.example",
    );
    expect(response.headers.get("WWW-Authenticate")).toBe(
      'Bearer realm="bump-mcp"',
    );
    expect(
      commaSeparatedHeader(response, "Access-Control-Expose-Headers"),
    ).toContain("www-authenticate");
  });

  it("advertises the complete administration tool surface", async () => {
    const response = await POST(
      mcpRequest({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/list",
        params: {},
      }),
    );
    const message = await readJsonRpcResponse(response);
    const result = message.result as {
      tools: Array<{
        name: string;
        inputSchema?: { required?: string[] };
        annotations?: {
          readOnlyHint?: boolean;
          destructiveHint?: boolean;
        };
      }>;
    };

    expect(response.status).toBe(200);
    expect(result.tools.map((tool) => tool.name).sort()).toEqual(
      [
        "connect_github_repository",
        "create_changelog",
        "delete_changelog",
        "disconnect_repository",
        "generate_changelog",
        "get_changelog",
        "get_changelog_generation",
        "get_product_settings",
        "get_repository",
        "get_repository_backlog",
        "list_changelog_candidates",
        "list_changelogs",
        "list_github_installation_repositories",
        "list_github_installations",
        "list_repositories",
        "list_repository_branches",
        "move_repository_cursor",
        "publish_changelog",
        "resolve_repository_ref",
        "set_repository_branch",
        "start_github_connection",
        "update_changelog",
        "update_product_settings",
      ].sort(),
    );
    expect(
      result.tools.find((tool) => tool.name === "list_changelogs")
        ?.annotations,
    ).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(
      result.tools.find((tool) => tool.name === "publish_changelog")
        ?.annotations,
    ).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(
      result.tools.find((tool) => tool.name === "delete_changelog")
        ?.annotations,
    ).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(
      result.tools.find((tool) => tool.name === "resolve_repository_ref")
        ?.annotations,
    ).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(
      result.tools.find((tool) => tool.name === "move_repository_cursor")
        ?.annotations,
    ).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(
      result.tools.find((tool) => tool.name === "set_repository_branch")
        ?.annotations,
    ).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(
      result.tools.find((tool) => tool.name === "generate_changelog")
        ?.annotations,
    ).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(
      result.tools.find((tool) => tool.name === "update_product_settings")
        ?.annotations,
    ).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    for (const toolName of [
      "delete_changelog",
      "connect_github_repository",
      "disconnect_repository",
      "generate_changelog",
      "move_repository_cursor",
      "publish_changelog",
      "set_repository_branch",
    ]) {
      expect(
        result.tools.find((tool) => tool.name === toolName)?.inputSchema
          ?.required,
      ).toContain("confirm");
    }
    expect(
      result.tools.find(
        (tool) => tool.name === "get_changelog_generation",
      )?.annotations,
    ).toMatchObject({ readOnlyHint: false, destructiveHint: false });
  });
});
