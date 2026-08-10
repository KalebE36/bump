import "server-only";

import { App } from "octokit";

export const GITHUB_INSTALL_STATE_COOKIE = "bump-github-install-state";

let githubApp: App | undefined;

function requiredGitHubEnvironmentVariable(
  name: "GITHUB_APP_ID" | "GITHUB_PRIVATE_KEY",
) {
  const value =
    name === "GITHUB_APP_ID"
      ? process.env.GITHUB_APP_ID ?? process.env.NEXT_PUBLIC_GITHUB_APP_ID
      : process.env.GITHUB_PRIVATE_KEY;

  if (!value) {
    throw new Error(`${name} is not configured`);
  }

  return value;
}

export function getGitHubApp() {
  githubApp ??= new App({
    appId: requiredGitHubEnvironmentVariable("GITHUB_APP_ID"),
    privateKey: requiredGitHubEnvironmentVariable(
      "GITHUB_PRIVATE_KEY",
    ).replaceAll("\\n", "\n"),
  });

  return githubApp;
}

export function shouldUseSecureGitHubCookie() {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;

  if (appUrl) {
    try {
      return new URL(appUrl).protocol === "https:";
    } catch {
      // Let production default to secure cookies when the URL is malformed.
    }
  }

  return process.env.NODE_ENV === "production";
}

export type GitHubRepositoryOption = {
  id: number;
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  isPrivate: boolean;
  htmlUrl: string;
  updatedAt: string | null;
};

export type GitHubInstallationOption = {
  id: number;
  accountName: string;
  manageUrl: string;
};

export type GitHubBranchOption = {
  name: string;
  sha: string;
  isProtected: boolean;
};

function installationAccountName(account: unknown) {
  if (!account || typeof account !== "object") {
    return "GitHub account";
  }

  if ("login" in account && typeof account.login === "string") {
    return account.login;
  }

  if ("slug" in account && typeof account.slug === "string") {
    return account.slug;
  }

  if ("name" in account && typeof account.name === "string") {
    return account.name;
  }

  return "GitHub account";
}

function repositoryUpdatedAtTimestamp(repository: GitHubRepositoryOption) {
  if (!repository.updatedAt) {
    return Number.NEGATIVE_INFINITY;
  }

  const timestamp = Date.parse(repository.updatedAt);

  return Number.isNaN(timestamp) ? Number.NEGATIVE_INFINITY : timestamp;
}

export async function getGitHubInstallation(
  installationId: number,
): Promise<GitHubInstallationOption> {
  const { data: installation } =
    await getGitHubApp().octokit.rest.apps.getInstallation({
      installation_id: installationId,
    });

  return {
    id: installation.id,
    accountName: installationAccountName(installation.account),
    manageUrl: installation.html_url,
  };
}

export async function getInstallationRepositories(installationId: number) {
  const app = getGitHubApp();
  const [installation, octokit] = await Promise.all([
    getGitHubInstallation(installationId),
    app.getInstallationOctokit(installationId),
  ]);
  const accessibleRepositories = await octokit.paginate(
    octokit.rest.apps.listReposAccessibleToInstallation,
    { per_page: 100 },
  );
  const repositories = accessibleRepositories
    .map(
      (repository): GitHubRepositoryOption => ({
        id: repository.id,
        owner: repository.owner.login,
        name: repository.name,
        fullName: repository.full_name,
        defaultBranch: repository.default_branch,
        isPrivate: repository.private,
        htmlUrl: repository.html_url,
        updatedAt: repository.updated_at,
      }),
    )
    .sort((left, right) => {
      const updatedAtDifference =
        repositoryUpdatedAtTimestamp(right) -
        repositoryUpdatedAtTimestamp(left);

      return (
        updatedAtDifference ||
        left.fullName.localeCompare(right.fullName, undefined, {
          sensitivity: "base",
        })
      );
    });

  return {
    installation,
    repositories,
    octokit,
  };
}

export async function getRepositoryBranches({
  installationId,
  owner,
  name,
}: {
  installationId: number;
  owner: string;
  name: string;
}) {
  const octokit = await getGitHubApp().getInstallationOctokit(installationId);
  const branches = await octokit.paginate(octokit.rest.repos.listBranches, {
    owner,
    repo: name,
    per_page: 100,
  });

  return branches.map(
    (branch): GitHubBranchOption => ({
      name: branch.name,
      sha: branch.commit.sha,
      isProtected: branch.protected,
    }),
  );
}
