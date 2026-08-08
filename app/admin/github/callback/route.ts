import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/auth";
import {
  getGitHubApp,
  GITHUB_INSTALL_STATE_COOKIE,
} from "@/lib/github";

function stateMatches(actual: string | null, expected: string | undefined) {
  if (!actual || !expected) {
    return false;
  }

  const actualBytes = Buffer.from(actual);
  const expectedBytes = Buffer.from(expected);

  return (
    actualBytes.length === expectedBytes.length &&
    timingSafeEqual(actualBytes, expectedBytes)
  );
}

function redirectToAdmin(request: NextRequest, error: string) {
  const url = new URL("/admin", request.url);
  url.searchParams.set("github_error", error);
  const response = NextResponse.redirect(url);
  response.cookies.set(GITHUB_INSTALL_STATE_COOKIE, "", {
    expires: new Date(0),
    path: "/admin/github",
  });
  return response;
}

export async function GET(request: NextRequest) {
  await requireAdminSession();

  const expectedState = request.cookies.get(
    GITHUB_INSTALL_STATE_COOKIE,
  )?.value;
  const state = request.nextUrl.searchParams.get("state");

  if (!stateMatches(state, expectedState)) {
    return redirectToAdmin(request, "invalid_state");
  }

  const rawInstallationId =
    request.nextUrl.searchParams.get("installation_id");
  const installationId = Number(rawInstallationId);

  if (!Number.isSafeInteger(installationId) || installationId <= 0) {
    return redirectToAdmin(request, "invalid_installation");
  }

  try {
    await getGitHubApp().octokit.rest.apps.getInstallation({
      installation_id: installationId,
    });
  } catch {
    return redirectToAdmin(request, "installation_unavailable");
  }

  const selectionUrl = new URL("/admin/github/select", request.url);
  selectionUrl.searchParams.set("installation_id", String(installationId));
  const response = NextResponse.redirect(selectionUrl);
  response.cookies.set(GITHUB_INSTALL_STATE_COOKIE, "", {
    expires: new Date(0),
    path: "/admin/github",
  });
  return response;
}
