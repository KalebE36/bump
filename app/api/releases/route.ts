import { NextResponse, type NextRequest } from "next/server";
import {
  getPublishedReleasesPage,
  InvalidReleaseCursorError,
} from "@/lib/releases";

export async function GET(request: NextRequest) {
  const cursor = request.nextUrl.searchParams.get("cursor") ?? undefined;

  try {
    return NextResponse.json(await getPublishedReleasesPage(cursor));
  } catch (error) {
    if (error instanceof InvalidReleaseCursorError) {
      return NextResponse.json(
        { error: "Invalid release cursor" },
        { status: 400 },
      );
    }

    throw error;
  }
}
