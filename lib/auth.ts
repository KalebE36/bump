import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";
import { SignJWT, jwtVerify, type JWTPayload } from "jose";
import { cookies } from "next/headers";

export const ADMIN_SESSION_COOKIE = "bump-admin-session";

const SESSION_ALGORITHM = "HS256";
const SESSION_ISSUER = "bump";
const SESSION_AUDIENCE = "bump-admin";
const SESSION_SUBJECT = "admin";
const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
const MINIMUM_SESSION_SECRET_BYTES = 32;

type AdminSessionPayload = JWTPayload & {
  role: "admin";
};

export type AdminSession = {
  role: "admin";
  expiresAt: Date;
};

export class AdminAuthenticationRequiredError extends Error {
  constructor() {
    super("Admin authentication is required");
    this.name = "AdminAuthenticationRequiredError";
  }
}

function requiredEnvironmentVariable(name: "ADMIN_PASSWORD" | "SESSION_SECRET") {
  const value = process.env[name];

  if (!value) {
    throw new Error(`${name} is not configured`);
  }

  return value;
}

function sessionKey() {
  const key = new TextEncoder().encode(
    requiredEnvironmentVariable("SESSION_SECRET"),
  );

  if (key.byteLength < MINIMUM_SESSION_SECRET_BYTES) {
    throw new Error(
      `SESSION_SECRET must be at least ${MINIMUM_SESSION_SECRET_BYTES} bytes`,
    );
  }

  return key;
}

function digest(value: string) {
  return createHash("sha256").update(value, "utf8").digest();
}

function shouldUseSecureCookie() {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;

  if (appUrl) {
    try {
      return new URL(appUrl).protocol === "https:";
    } catch {
      // Let production default to secure cookies when NEXT_PUBLIC_APP_URL is malformed.
    }
  }

  return process.env.NODE_ENV === "production";
}

export function verifyAdminPassword(candidate: string) {
  const candidateDigest = digest(candidate);
  const expectedDigest = digest(requiredEnvironmentVariable("ADMIN_PASSWORD"));

  return timingSafeEqual(candidateDigest, expectedDigest);
}

async function createAdminSessionToken(expiresAt: Date) {
  return new SignJWT({ role: "admin" } satisfies AdminSessionPayload)
    .setProtectedHeader({ alg: SESSION_ALGORITHM, typ: "JWT" })
    .setIssuedAt()
    .setIssuer(SESSION_ISSUER)
    .setAudience(SESSION_AUDIENCE)
    .setSubject(SESSION_SUBJECT)
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .sign(sessionKey());
}

export async function verifyAdminSessionToken(
  token: string | undefined,
): Promise<AdminSession | null> {
  if (!token) {
    return null;
  }

  try {
    const { payload } = await jwtVerify<AdminSessionPayload>(
      token,
      sessionKey(),
      {
        algorithms: [SESSION_ALGORITHM],
        issuer: SESSION_ISSUER,
        audience: SESSION_AUDIENCE,
        subject: SESSION_SUBJECT,
      },
    );

    if (payload.role !== "admin" || typeof payload.exp !== "number") {
      return null;
    }

    return {
      role: "admin",
      expiresAt: new Date(payload.exp * 1000),
    };
  } catch {
    return null;
  }
}

export async function createAdminSession() {
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);
  const token = await createAdminSessionToken(expiresAt);
  const cookieStore = await cookies();

  cookieStore.set(ADMIN_SESSION_COOKIE, token, {
    httpOnly: true,
    secure: shouldUseSecureCookie(),
    sameSite: "lax",
    expires: expiresAt,
    path: "/",
  });

  return { role: "admin", expiresAt } satisfies AdminSession;
}

export async function getAdminSession() {
  const token = (await cookies()).get(ADMIN_SESSION_COOKIE)?.value;
  return verifyAdminSessionToken(token);
}

export async function deleteAdminSession() {
  (await cookies()).delete(ADMIN_SESSION_COOKIE);
}

export async function requireAdminSession() {
  const session = await getAdminSession();

  if (!session) {
    throw new AdminAuthenticationRequiredError();
  }

  return session;
}
