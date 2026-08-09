import { requireAdminSession } from "@/lib/auth";
import { publicConfig } from "@/lib/public-config";
import { AdminShell } from "../_components/admin-shell";

export default async function SettingsPage() {
  await requireAdminSession();

  return (
    <AdminShell
      title="Settings"
      description={`Product, repository, and ${publicConfig.changelogTitle.toLowerCase()} settings.`}
    >
      <div className="border-t border-border py-10 text-sm text-muted-foreground">
        Settings controls will appear here.
      </div>
    </AdminShell>
  );
}
