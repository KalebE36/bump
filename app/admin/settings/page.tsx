import { AdminShell } from "../_components/admin-shell";
import { publicConfig } from "@/lib/public-config";

export default function SettingsPage() {
  return (
    <AdminShell
      title="Settings"
      description={`Repository and ${publicConfig.changelogTitle.toLowerCase()} settings.`}
    >
      <div className="border-t border-border py-10 text-sm text-muted-foreground">
        Settings controls will appear here.
      </div>
    </AdminShell>
  );
}
