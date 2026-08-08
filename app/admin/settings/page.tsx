import { AdminShell } from "../_components/admin-shell";

export default function SettingsPage() {
  return (
    <AdminShell
      title="Settings"
      description="Repository and changelog settings."
    >
      <div className="border-t border-border py-10 text-sm text-muted-foreground">
        Settings controls will appear here.
      </div>
    </AdminShell>
  );
}
