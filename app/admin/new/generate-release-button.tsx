"use client";

import { Sparkles } from "lucide-react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";

function GenerateButton() {
  const { pending } = useFormStatus();

  return (
    <Button type="submit" disabled={pending}>
      <Sparkles data-icon="inline-start" />
      {pending ? "Reading GitHub and drafting…" : "Generate draft"}
    </Button>
  );
}

export function GenerateReleaseButton({
  action,
}: {
  action: () => Promise<void>;
}) {
  return (
    <form action={action}>
      <GenerateButton />
    </form>
  );
}
