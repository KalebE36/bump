import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const githubRouteMocks = vi.hoisted(() => ({
  getInstallation: vi.fn(),
  getInstallationUrl: vi.fn(),
  getKnownGitHubInstallationIds: vi.fn(),
  requireAdminSession: vi.fn(),
  shouldUseSecureGitHubCookie: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireAdminSession: githubRouteMocks.requireAdminSession,
}));

vi.mock("@/lib/github", () => ({
  GITHUB_INSTALL_STATE_COOKIE: "bump-github-install-state",
  getGitHubApp: () => ({
    getInstallationUrl: githubRouteMocks.getInstallationUrl,
    octokit: {
      rest: {
        apps: {
          getInstallation: githubRouteMocks.getInstallation,
        },
      },
    },
  }),
  shouldUseSecureGitHubCookie:
    githubRouteMocks.shouldUseSecureGitHubCookie,
}));

vi.mock("@/lib/github-installations", () => ({
  getKnownGitHubInstallationIds:
    githubRouteMocks.getKnownGitHubInstallationIds,
}));

import { GET as handleGitHubCallback } from "@/app/admin/github/callback/route";
import { GET as handleGitHubInstall } from "@/app/admin/github/install/route";

const BIND_ORIGIN = "http://0.0.0.0:3000";
const PUBLIC_ORIGIN = "http://localhost:3000";
const STATE_COOKIE = "bump-github-install-state";

function expectPublicRedirect(response: Response, path: string) {
  const location = response.headers.get("location");

  expect(response.status).toBe(307);
  expect(location).toBe(`${PUBLIC_ORIGIN}${path}`);
  expect(location).not.toContain("0.0.0.0");
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_APP_URL", PUBLIC_ORIGIN);
  githubRouteMocks.requireAdminSession.mockResolvedValue({
    role: "admin",
    expiresAt: new Date("2099-01-01T00:00:00.000Z"),
  });
  githubRouteMocks.getInstallation.mockResolvedValue({ data: { id: 42 } });
  githubRouteMocks.getKnownGitHubInstallationIds.mockResolvedValue([]);
  githubRouteMocks.shouldUseSecureGitHubCookie.mockReturnValue(false);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("GitHub route redirect origins", () => {
  it("uses the configured public origin after a successful callback", async () => {
    const state = "matching-state";
    const request = new NextRequest(
      `${BIND_ORIGIN}/admin/github/callback?installation_id=42&state=${state}`,
      { headers: { cookie: `${STATE_COOKIE}=${state}` } },
    );

    const response = await handleGitHubCallback(request);

    expectPublicRedirect(
      response,
      "/admin/github/select?installation_id=42",
    );
    expect(githubRouteMocks.getInstallation).toHaveBeenCalledWith({
      installation_id: 42,
    });
  });

  it("uses the configured public origin for callback errors", async () => {
    const request = new NextRequest(
      `${BIND_ORIGIN}/admin/github/callback?installation_id=42&state=wrong-state`,
      { headers: { cookie: `${STATE_COOKIE}=expected-state` } },
    );

    const response = await handleGitHubCallback(request);

    expectPublicRedirect(response, "/admin?github_error=invalid_state");
    expect(githubRouteMocks.getInstallation).not.toHaveBeenCalled();
  });

  it.each([
    {
      installationIds: [42],
      path: "/admin/github/select?installation_id=42",
    },
    {
      installationIds: [42, 84],
      path: "/admin/github/installations",
    },
  ])(
    "uses the configured public origin for install redirects to $path",
    async ({ installationIds, path }) => {
      githubRouteMocks.getKnownGitHubInstallationIds.mockResolvedValue(
        installationIds,
      );
      const request = new Request(`${BIND_ORIGIN}/admin/github/install`);

      const response = await handleGitHubInstall(request);

      expectPublicRedirect(response, path);
      expect(githubRouteMocks.getInstallationUrl).not.toHaveBeenCalled();
    },
  );

  it("uses the configured public origin when install setup fails", async () => {
    githubRouteMocks.getKnownGitHubInstallationIds.mockRejectedValue(
      new Error("database unavailable"),
    );
    const request = new Request(`${BIND_ORIGIN}/admin/github/install`);

    const response = await handleGitHubInstall(request);

    expectPublicRedirect(response, "/admin?github_error=configuration");
  });
});
