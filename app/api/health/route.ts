import { databaseHealth } from "../../../src/services/health";
import { db } from "../../../src/web/db";

export const dynamic = "force-dynamic";

/** Behind the same login as the rest of the app. */
export async function GET() {
  const health = await databaseHealth(db());
  const ready = health.database === "ok" && health.triaged > 0 && health.triaged === health.requests;
  return Response.json({ ready, ...health }, { status: ready ? 200 : 503 });
}
