import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/auth";
import {
  getManagedReleaseGenerationStatus,
  ReleaseGenerationManagementError,
} from "@/lib/release-generation-management";
import { generationProgressView } from "@/lib/release-generation-progress";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const [session, { id }] = await Promise.all([getAdminSession(), params]);

  if (!session) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401 },
    );
  }

  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: "Release not found" }, { status: 404 });
  }

  let generation;

  try {
    generation = await getManagedReleaseGenerationStatus(id);
  } catch (error) {
    if (
      error instanceof ReleaseGenerationManagementError &&
      error.code === "release_not_found"
    ) {
      return NextResponse.json(
        { error: "Release not found" },
        { status: 404 },
      );
    }

    throw error;
  }

  const view = generationProgressView(generation.progress);

  return NextResponse.json(
    {
      status: generation.status,
      currentStage: view.currentStage,
      completedStages: view.completedStages,
      technicalLogs: view.technicalLogs,
      error: view.error,
    },
    {
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
      },
    },
  );
}
