import { requireAdminSession } from "@/lib/auth";
import { AdminShell } from "../../_components/admin-shell";

export default async function AdminReleasePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdminSession();
  const { id } = await params;

  return (
    <AdminShell
      title={`Release ${id}`}
      description="View or edit an existing draft or published release."
    >
      <div className="border-t border-border py-10 text-sm text-muted-foreground">
        Release content and sources will appear here.
      </div>
    </AdminShell>
  );
}
