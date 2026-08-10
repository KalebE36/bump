import { AdminShell } from "../_components/admin-shell";
import { ReleaseRangeSkeleton } from "./release-range-skeleton";

export default function NewReleaseLoading() {
  return (
    <AdminShell
      title="New release"
      description="Choose the repositories that shipped together and generate one product-level changelog draft."
    >
      <ReleaseRangeSkeleton />
    </AdminShell>
  );
}
