import { notFound, permanentRedirect } from "next/navigation";
import { getLegacyPublishedReleaseVersion } from "@/lib/releases";

export const dynamic = "force-dynamic";

type RepositoryReleasePageProps = {
  params: Promise<{ owner: string; repository: string; version: string }>;
};

export default async function RepositoryReleasePage({
  params,
}: RepositoryReleasePageProps) {
  const { owner, repository, version } = await params;
  const canonicalVersion = await getLegacyPublishedReleaseVersion({
    owner,
    repository,
    version,
  });

  if (!canonicalVersion) {
    notFound();
  }

  permanentRedirect(`/releases/${encodeURIComponent(canonicalVersion)}`);
}
