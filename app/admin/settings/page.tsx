import { requireAdminSession } from "@/lib/auth";
import { getBranding } from "@/lib/branding";
import { AdminShell } from "../_components/admin-shell";
import { BrandingForm } from "./branding-form";

export default async function SettingsPage() {
  await requireAdminSession();
  const branding = await getBranding();

  return (
    <AdminShell
      title="Settings"
      description="Manage the identity, public copy, and destinations used across your changelog."
    >
      <BrandingForm branding={branding} />
    </AdminShell>
  );
}
