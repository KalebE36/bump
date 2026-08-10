import { and, eq, lte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { releases } from "@/db/schema";
import { getAdminSession } from "@/lib/auth";
import { getDefaultProduct } from "@/lib/products";
import {
  failReleaseGenerationProgress,
  generationProgressView,
  isReleaseGenerationTimestampStale,
  readReleaseGenerationProgress,
  RELEASE_GENERATION_INTERRUPTED_MESSAGE,
  RELEASE_GENERATION_STALE_AFTER_MS,
} from "@/lib/release-generation-progress";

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

  const product = await getDefaultProduct();
  const db = getDb();
  const [release] = await db
    .select({
      status: releases.status,
      generationContext: releases.generationContext,
      updatedAt: releases.updatedAt,
    })
    .from(releases)
    .where(and(eq(releases.id, id), eq(releases.productId, product.id)))
    .limit(1);

  if (!release) {
    return NextResponse.json({ error: "Release not found" }, { status: 404 });
  }

  let status = release.status;
  let generationContext = release.generationContext;
  let progress = readReleaseGenerationProgress(generationContext);

  if (
    status === "generating" &&
    progress &&
    isReleaseGenerationTimestampStale(release.updatedAt)
  ) {
    const failedProgress = failReleaseGenerationProgress(progress, {
      code: "generation_interrupted",
      message: RELEASE_GENERATION_INTERRUPTED_MESSAGE,
    });
    const [recoveredRelease] = await db
      .update(releases)
      .set({
        status: "generation_failed",
        generationContext: {
          ...generationContext,
          generationProgress: failedProgress,
        },
        updatedAt: new Date(failedProgress.updatedAt),
      })
      .where(
        and(
          eq(releases.id, id),
          eq(releases.productId, product.id),
          eq(releases.status, "generating"),
          lte(
            releases.updatedAt,
            new Date(Date.now() - RELEASE_GENERATION_STALE_AFTER_MS),
          ),
        ),
      )
      .returning({
        status: releases.status,
        generationContext: releases.generationContext,
      });

    if (recoveredRelease) {
      status = recoveredRelease.status;
      generationContext = recoveredRelease.generationContext;
      progress = readReleaseGenerationProgress(generationContext);
    } else {
      const [currentRelease] = await db
        .select({
          status: releases.status,
          generationContext: releases.generationContext,
        })
        .from(releases)
        .where(and(eq(releases.id, id), eq(releases.productId, product.id)))
        .limit(1);

      if (!currentRelease) {
        return NextResponse.json(
          { error: "Release not found" },
          { status: 404 },
        );
      }

      status = currentRelease.status;
      generationContext = currentRelease.generationContext;
      progress = readReleaseGenerationProgress(generationContext);
    }
  }

  const view = generationProgressView(progress);

  return NextResponse.json(
    {
      status,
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
