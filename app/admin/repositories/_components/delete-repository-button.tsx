"use client";

import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { deleteRepositoryAction } from "../actions";

type DeleteRepositoryButtonProps = {
  repositoryId: string;
  repositoryName: string;
};

export function DeleteRepositoryButton({
  repositoryId,
  repositoryName,
}: DeleteRepositoryButtonProps) {
  const deleteAction = deleteRepositoryAction.bind(null, repositoryId);

  return (
    <form
      action={deleteAction}
      onSubmit={(event) => {
        if (
          !window.confirm(
            `Remove ${repositoryName} from Bump? Its releases and generated notes will also be permanently deleted. The GitHub repository will not be changed.`,
          )
        ) {
          event.preventDefault();
        }
      }}
    >
      <Button type="submit" variant="destructive">
        <Trash2 data-icon="inline-start" />
        Remove repository
      </Button>
    </form>
  );
}
