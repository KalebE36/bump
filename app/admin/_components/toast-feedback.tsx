"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";

type ToastFeedbackProps = {
  id: string;
  title: string;
  description?: string;
  clearQueryParams?: string[];
  duration?: number;
  eventKey?: unknown;
  variant: "success" | "error" | "info" | "warning";
};

export function ToastFeedback({
  id,
  title,
  description,
  clearQueryParams = [],
  duration,
  eventKey,
  variant,
}: ToastFeedbackProps) {
  const searchParams = useSearchParams();
  const clearQueryParamsKey = clearQueryParams.join("\u0000");
  const queryFeedbackKey = clearQueryParamsKey
    ? clearQueryParamsKey
        .split("\u0000")
        .map((parameter) =>
          JSON.stringify([parameter, searchParams.getAll(parameter)]),
        )
        .join("\u0000")
    : null;
  const shouldShow = clearQueryParamsKey
    ? clearQueryParamsKey
        .split("\u0000")
        .some((parameter) => searchParams.has(parameter))
    : true;

  useEffect(() => {
    if (!shouldShow) {
      return;
    }

    toast[variant](title, { id, description, duration });

    if (!clearQueryParamsKey) {
      return;
    }

    const url = new URL(window.location.href);

    for (const parameter of clearQueryParamsKey.split("\u0000")) {
      url.searchParams.delete(parameter);
    }

    window.history.replaceState(
      null,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
  }, [
    clearQueryParamsKey,
    description,
    duration,
    eventKey,
    id,
    queryFeedbackKey,
    shouldShow,
    title,
    variant,
  ]);

  return null;
}
