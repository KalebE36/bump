"use client";

import { Sparkles } from "lucide-react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";

function GenerateButton({
  label,
  disabled,
}: {
  label: string;
  disabled: boolean;
}) {
  const { pending } = useFormStatus();

  return (
    <Button type="submit" disabled={disabled || pending}>
      <Sparkles data-icon="inline-start" />
      {pending ? "Reading GitHub and drafting…" : label}
    </Button>
  );
}

export function GenerateReleaseButton({
  label = "Generate selected draft",
  disabled = false,
}: {
  label?: string;
  disabled?: boolean;
}) {
  return <GenerateButton label={label} disabled={disabled} />;
}
