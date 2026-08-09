"use client";

import { Unplug } from "lucide-react";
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
            `Disconnect ${repositoryName} from future Bump releases? Existing release notes and the GitHub repository will not be changed.`,
          )
        ) {
          event.preventDefault();
        }
      }}
    >
      <Button type="submit" variant="destructive">
        <Unplug data-icon="inline-start" />
        Disconnect repository
      </Button>
    </form>
  );
}
