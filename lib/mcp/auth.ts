import { createHash, timingSafeEqual } from "node:crypto";
import { validateHostHeader } from "@modelcontextprotocol/server";

const MINIMUM_API_KEY_BYTES = 32;

type McpErrorOptions = {
  code: number;
  message: string;
  status: number;
  headers?: HeadersInit;
};

function mcpError({ code, message, status, headers }: McpErrorOptions) {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Cache-Control", "no-store");
  responseHeaders.set("Content-Type", "application/json");

  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      error: { code, message },
      id: null,
    }),
    { status, headers: responseHeaders },
  );
}

function originFromUrl(value: string) {
  try {
    const origin = new URL(value).origin;
    return origin === "null" ? null : origin;
  } catch {
    return null;
  }
}

function requestOrigin(value: string) {
  try {
    const url = new URL(value);

    if (
      url.origin === "null" ||
      url.username ||
      url.password ||
      (url.pathname !== "" && url.pathname !== "/") ||
      url.search ||
      url.hash
    ) {
      return null;
    }

    return url.origin;
  } catch {
    return null;
  }
}

function allowedOrigins() {
  const configuredOrigins = (process.env.MCP_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();

  if (appUrl) {
    configuredOrigins.push(appUrl);
  }

  return new Set(
    configuredOrigins
      .map(originFromUrl)
      .filter((origin): origin is string => origin !== null),
  );
}

function hostnameFromUrl(value: string) {
  try {
    return new URL(value).hostname.toLowerCase() || null;
  } catch {
    return null;
  }
}

function configuredHostname(value: string) {
  try {
    const url = new URL(`http://${value}`);

    if (
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      return null;
    }

    return url.hostname.toLowerCase() || null;
  } catch {
    return null;
  }
}

function allowedHostnames() {
  const configuredHosts = (process.env.MCP_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .map(configuredHostname);
  const configuredUrls = [process.env.NEXT_PUBLIC_APP_URL ?? ""]
    .map((value) => value.trim())
    .filter(Boolean)
    .map(hostnameFromUrl);

  return [...new Set([...configuredHosts, ...configuredUrls])].filter(
    (hostname): hostname is string => hostname !== null,
  );
}

function bearerCredential(authorization: string | null) {
  if (!authorization) {
    return null;
  }

  const match = authorization.trim().match(/^Bearer[\t ]+([^\s,]+)$/i);
  return match?.[1] ?? null;
}

function digest(value: string) {
  return createHash("sha256").update(value, "utf8").digest();
}

/** Returns the canonical request Origin when it is explicitly allowlisted. */
export function getMcpCorsOrigin(request: Request): string | null {
  const originHeader = request.headers.get("Origin");

  if (originHeader === null) {
    return null;
  }

  const origin = requestOrigin(originHeader);
  return origin && allowedOrigins().has(origin) ? origin : null;
}

/**
 * Validates request routing and browser-origin boundaries without requiring a
 * credential. CORS preflight requests use this because browsers intentionally
 * omit Authorization from OPTIONS requests.
 */
export function validateMcpRequestSource(request: Request): Response | null {
  const host = validateHostHeader(
    request.headers.get("Host"),
    allowedHostnames(),
  );

  if (!host.ok) {
    return mcpError({
      code: -32003,
      message: "Forbidden",
      status: 403,
    });
  }

  const originHeader = request.headers.get("Origin");

  if (originHeader !== null && getMcpCorsOrigin(request) === null) {
    return mcpError({
      code: -32003,
      message: "Forbidden",
      status: 403,
    });
  }

  return null;
}

/**
 * Validates the browser origin and bearer credential for an MCP request.
 * Returns an HTTP/JSON-RPC error response when validation fails, or null when
 * the request may continue to the MCP handler.
 */
export function validateMcpRequest(request: Request): Response | null {
  const sourceRejection = validateMcpRequestSource(request);

  if (sourceRejection) {
    return sourceRejection;
  }

  const apiKey = process.env.MCP_API_KEY;

  if (!apiKey || Buffer.byteLength(apiKey, "utf8") < MINIMUM_API_KEY_BYTES) {
    return mcpError({
      code: -32000,
      message: "MCP server authentication is not configured",
      status: 503,
    });
  }

  const credential = bearerCredential(request.headers.get("Authorization"));

  if (!credential || !timingSafeEqual(digest(credential), digest(apiKey))) {
    return mcpError({
      code: -32001,
      message: "Unauthorized",
      status: 401,
      headers: { "WWW-Authenticate": 'Bearer realm="bump-mcp"' },
    });
  }

  return null;
}
