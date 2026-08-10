"use client";

import { LoaderCircle, Trash2 } from "lucide-react";
import { useRef } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { deleteReleaseAction } from "./actions";

type DeleteReleaseButtonProps = {
  releaseId: string;
  releaseName: string;
  published: boolean;
};

function DeleteButton({
  releaseName,
  onConfirm,
}: {
  releaseName: string;
  onConfirm: () => void;
}) {
  const { pending } = useFormStatus();

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
      disabled={pending}
      aria-label={
        pending
          ? `Permanently deleting ${releaseName}`
          : `Permanently delete ${releaseName}`
      }
      onClick={onConfirm}
    >
      {pending ? (
        <LoaderCircle
          className="animate-spin"
          data-icon="inline-start"
          aria-hidden="true"
        />
      ) : (
        <Trash2 data-icon="inline-start" aria-hidden="true" />
      )}
      <span aria-live="polite">{pending ? "Deleting…" : "Delete"}</span>
    </Button>
  );
}

export function DeleteReleaseButton({
  releaseId,
  releaseName,
  published,
}: DeleteReleaseButtonProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const deleteAction = deleteReleaseAction.bind(null, releaseId);
  const confirmation = published
    ? `Permanently delete the published release “${releaseName}” and all of its changelog content? This cannot be undone. Repository cursors will not be rewound, so its commits will not return to the release queue.`
    : `Permanently delete “${releaseName}” and all of its changelog content? This cannot be undone.`;

  return (
    <form ref={formRef} action={deleteAction}>
      <DeleteButton
        releaseName={releaseName}
        onConfirm={() => {
          if (window.confirm(confirmation)) {
            formRef.current?.requestSubmit();
          }
        }}
      />
    </form>
  );
}
