import { AdminShell } from "../_components/admin-shell";

export default function NewReleasePage() {
  return (
    <AdminShell
      title="New changelog"
      description="Generate and review a new changelog draft."
    >
      <div className="border-t border-border py-10 text-sm text-muted-foreground">
        Generation and review controls will appear here.
      </div>
    </AdminShell>
  );
}
