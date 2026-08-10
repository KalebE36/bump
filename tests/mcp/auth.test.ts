import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  getMcpCorsOrigin,
  validateMcpRequest,
  validateMcpRequestSource,
} from "../../lib/mcp/auth";

const VALID_API_KEY = "mcp_test_key_abcdefghijklmnopqrstuvwxyz";
const ENVIRONMENT_VARIABLES = [
  "MCP_API_KEY",
  "MCP_ALLOWED_HOSTS",
  "MCP_ALLOWED_ORIGINS",
  "NEXT_PUBLIC_APP_URL",
] as const;
const originalEnvironment = Object.fromEntries(
  ENVIRONMENT_VARIABLES.map((name) => [name, process.env[name]]),
);

function request(headers: HeadersInit = {}) {
  const requestHeaders = new Headers(headers);

  if (!requestHeaders.has("Host")) {
    requestHeaders.set("Host", "bump.example");
  }

  return new Request("https://bump.example/api/mcp", {
    headers: requestHeaders,
  });
}

function authenticatedHeaders(extra: HeadersInit = {}) {
  return new Headers({
    Authorization: `Bearer ${VALID_API_KEY}`,
    ...Object.fromEntries(new Headers(extra)),
  });
}

beforeEach(() => {
  process.env.MCP_API_KEY = VALID_API_KEY;
  delete process.env.MCP_ALLOWED_HOSTS;
  delete process.env.MCP_ALLOWED_ORIGINS;
  process.env.NEXT_PUBLIC_APP_URL = "https://bump.example";
});

afterEach(() => {
  for (const name of ENVIRONMENT_VARIABLES) {
    const value = originalEnvironment[name];

    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
});

describe("validateMcpRequest", () => {
  it("allows an authenticated non-browser request without an Origin", () => {
    expect(validateMcpRequest(request(authenticatedHeaders()))).toBeNull();
  });

  it("rejects a Host outside the configured hostname allowlist", async () => {
    const response = validateMcpRequest(
      request(authenticatedHeaders({ Host: "attacker.example" })),
    );

    expect(response?.status).toBe(403);
    await expect(response?.json()).resolves.toMatchObject({
      error: { code: -32003, message: "Forbidden" },
    });
  });

  it("accepts additional static hostnames with or without request ports", () => {
    process.env.MCP_ALLOWED_HOSTS = "mcp.internal, localhost:3000";

    for (const host of ["mcp.internal", "localhost:3001"]) {
      expect(
        validateMcpRequest(request(authenticatedHeaders({ Host: host }))),
      ).toBeNull();
    }
  });

  it("does not treat a trusted browser origin as an allowed request hostname", async () => {
    process.env.MCP_ALLOWED_ORIGINS = "https://developer.example";

    const response = validateMcpRequest(
      request(authenticatedHeaders({ Host: "developer.example" })),
    );

    expect(response?.status).toBe(403);
  });

  it("accepts exact origins derived from both origin configuration sources", () => {
    process.env.MCP_ALLOWED_ORIGINS =
      " https://developer.example/settings , http://localhost:3000 ";
    process.env.NEXT_PUBLIC_APP_URL = "https://bump.example/admin";

    for (const origin of [
      "https://developer.example",
      "http://localhost:3000",
      "https://bump.example",
    ]) {
      expect(
        validateMcpRequest(
          request(authenticatedHeaders({ Origin: origin })),
        ),
      ).toBeNull();
    }
  });

  it.each([
    "not an origin",
    "null",
    "https://developer.example/path",
    "https://attacker.example",
    "https://sub.developer.example",
  ])("rejects malformed or unallowed Origin %s", async (origin) => {
    process.env.MCP_ALLOWED_ORIGINS = "https://developer.example";

    const response = validateMcpRequest(
      request(authenticatedHeaders({ Origin: origin })),
    );

    expect(response?.status).toBe(403);
    expect(response?.headers.get("Cache-Control")).toBe("no-store");
    await expect(response?.json()).resolves.toMatchObject({
      jsonrpc: "2.0",
      error: { code: -32003, message: "Forbidden" },
      id: null,
    });
  });

  it.each([undefined, "x".repeat(31)])(
    "fails closed when MCP_API_KEY is missing or weak",
    async (apiKey) => {
      if (apiKey === undefined) {
        delete process.env.MCP_API_KEY;
      } else {
        process.env.MCP_API_KEY = apiKey;
      }

      const response = validateMcpRequest(request());

      expect(response?.status).toBe(503);
      expect(response?.headers.get("Cache-Control")).toBe("no-store");
      await expect(response?.json()).resolves.toMatchObject({
        jsonrpc: "2.0",
        error: { code: -32000 },
        id: null,
      });
    },
  );

  it("measures API-key strength in UTF-8 bytes", () => {
    process.env.MCP_API_KEY = "🔐".repeat(8);

    expect(validateMcpRequest(request())?.status).toBe(401);
  });

  it.each([
    undefined,
    "Basic dXNlcjpwYXNz",
    `Bearer ${VALID_API_KEY}, Bearer ${VALID_API_KEY}`,
    `Bearer ${VALID_API_KEY} extra`,
    "Bearer wrong-key",
  ])(
    "rejects a missing, malformed, multiple, or bad credential",
    async (value) => {
      const headers = new Headers();

      if (value !== undefined) {
        headers.set("Authorization", value);
      }

      const response = validateMcpRequest(request(headers));

      expect(response?.status).toBe(401);
      expect(response?.headers.get("Cache-Control")).toBe("no-store");
      expect(response?.headers.get("WWW-Authenticate")).toBe(
        'Bearer realm="bump-mcp"',
      );
      await expect(response?.json()).resolves.toMatchObject({
        jsonrpc: "2.0",
        error: { code: -32001, message: "Unauthorized" },
        id: null,
      });
    },
  );
});

describe("MCP request-source validation", () => {
  it("allows an authenticated-origin preflight without a Bearer credential", () => {
    process.env.MCP_ALLOWED_ORIGINS = "https://developer.example/app";
    const preflight = request({
      Host: "bump.example",
      Origin: "https://developer.example",
      "Access-Control-Request-Method": "POST",
    });

    expect(validateMcpRequestSource(preflight)).toBeNull();
    expect(getMcpCorsOrigin(preflight)).toBe("https://developer.example");
  });

  it("does not return a CORS origin for an untrusted source", () => {
    process.env.MCP_ALLOWED_ORIGINS = "https://developer.example";
    const untrusted = request({ Origin: "https://attacker.example" });

    expect(validateMcpRequestSource(untrusted)?.status).toBe(403);
    expect(getMcpCorsOrigin(untrusted)).toBeNull();
  });
});
