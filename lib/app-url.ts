import "server-only";

const DEFAULT_APP_URL = "http://localhost:3000";

export function getAppUrl(pathname: `/${string}`) {
  const configuredAppUrl =
    process.env.NEXT_PUBLIC_APP_URL?.trim() || DEFAULT_APP_URL;
  const appUrl = new URL(configuredAppUrl);

  if (
    (appUrl.protocol !== "http:" && appUrl.protocol !== "https:") ||
    appUrl.username ||
    appUrl.password
  ) {
    throw new Error(
      "NEXT_PUBLIC_APP_URL must be an HTTP(S) origin without credentials",
    );
  }

  appUrl.pathname = pathname;
  appUrl.search = "";
  appUrl.hash = "";

  return appUrl;
}
