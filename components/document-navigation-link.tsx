import type { ComponentProps } from "react";

// Route Handlers that redirect off-site must bypass Next's client router.
export function DocumentNavigationLink(props: ComponentProps<"a">) {
  return <a {...props} />;
}
