import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { getAppUrl } from "@/lib/app-url";
import { requireAdminSession } from "@/lib/auth";
import {
  getGitHubApp,
  GITHUB_INSTALL_STATE_COOKIE,
  shouldUseSecureGitHubCookie,
} from "@/lib/github";
import { getKnownGitHubInstallationIds } from "@/lib/github-installations";

const INSTALL_STATE_MAX_AGE_SECONDS = 10 * 60;

export async function GET(request: Request) {
  await requireAdminSession();

  try {
    const requestUrl = new URL(request.url);

    if (requestUrl.searchParams.get("new") !== "1") {
      const knownInstallationIds = await getKnownGitHubInstallationIds();

      if (knownInstallationIds.length === 1) {
        const selectionUrl = getAppUrl("/admin/github/select");
        selectionUrl.searchParams.set(
          "installation_id",
          String(knownInstallationIds[0]),
        );
        return NextResponse.redirect(selectionUrl);
      }

      if (knownInstallationIds.length > 1) {
        return NextResponse.redirect(
          getAppUrl("/admin/github/installations"),
        );
      }
    }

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
    const errorUrl = getAppUrl("/admin");
    errorUrl.searchParams.set("github_error", "configuration");
    return NextResponse.redirect(errorUrl);
  }
}
