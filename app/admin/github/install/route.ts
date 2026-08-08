import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/auth";
import {
  getGitHubApp,
  GITHUB_INSTALL_STATE_COOKIE,
  shouldUseSecureGitHubCookie,
} from "@/lib/github";

const INSTALL_STATE_MAX_AGE_SECONDS = 10 * 60;

export async function GET(request: Request) {
  await requireAdminSession();

  try {
    const state = randomBytes(32).toString("base64url");
    const installationUrl = await getGitHubApp().getInstallationUrl({ state });
    const response = NextResponse.redirect(installationUrl);

    response.cookies.set(GITHUB_INSTALL_STATE_COOKIE, state, {
      httpOnly: true,
      secure: shouldUseSecureGitHubCookie(),
      sameSite: "lax",
      maxAge: INSTALL_STATE_MAX_AGE_SECONDS,
      path: "/admin/github",
    });

    return response;
  } catch {
    return NextResponse.redirect(
      new URL("/admin?github_error=configuration", request.url),
    );
  }
}
