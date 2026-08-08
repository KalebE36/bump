import { requireAdminSession } from "@/lib/auth";
import { AdminShell } from "./_components/admin-shell";

export default async function AdminPage() {
  await requireAdminSession();

  return (
    <AdminShell
      title="Admin"
      description="Repository setup or the release dashboard will appear here."
    >
      <div className="border-t border-border py-10 text-sm text-muted-foreground">
        Admin content has not been implemented yet.
      </div>
    </AdminShell>
  );
}
