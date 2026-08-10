import { getDb } from "@/db";
import { getBranding } from "@/lib/branding";

export async function GET() {
  try {
    await getDb().execute("select 1");
  } catch (error) {
    console.error("Database health check failed", error);

    return Response.json(
      {
        status: "error",
        database: "unavailable",
        schema: "unknown",
      },
      { status: 503 },
    );
  }

  try {
    await getBranding();
  } catch (error) {
    console.error("Database schema health check failed", error);

    return Response.json(
      {
        status: "error",
        database: "connected",
        schema: "migration_required",
      },
      { status: 503 },
    );
  }

  return Response.json({
    status: "ok",
    database: "connected",
    schema: "ready",
  });
}
