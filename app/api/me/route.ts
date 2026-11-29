/** GET /api/me — who is signed in (null for guests). */
import { currentUser } from "@/lib/auth/server";

export async function GET() {
  const user = await currentUser();
  return Response.json({ user }, { headers: { "Cache-Control": "no-store" } });
}
