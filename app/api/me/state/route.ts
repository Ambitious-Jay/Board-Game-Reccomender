/** GET/PUT /api/me/state — the signed-in user's saved list, survey, filters and dismissals. */
import { parseSaveBody } from "@/lib/accountState";
import { currentUser } from "@/lib/auth/server";
import { loadState, saveState } from "@/lib/server/userState";

const noStore = { "Cache-Control": "no-store" };

export async function GET() {
  const user = await currentUser();
  if (!user) return Response.json({ error: "not signed in" }, { status: 401, headers: noStore });
  try {
    return Response.json({ state: await loadState(user.id) }, { headers: noStore });
  } catch (err) {
    console.error("loadState failed", err);
    return Response.json({ error: "could not load your saved data" }, { status: 503, headers: noStore });
  }
}

export async function PUT(request: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "not signed in" }, { status: 401, headers: noStore });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid JSON" }, { status: 400, headers: noStore });
  }
  const parsed = parseSaveBody(body);
  if (typeof parsed === "string") return Response.json({ error: parsed }, { status: 400, headers: noStore });
  try {
    await saveState(user.id, parsed);
    return Response.json({ ok: true }, { headers: noStore });
  } catch (err) {
    console.error("saveState failed", err);
    return Response.json({ error: "could not save" }, { status: 503, headers: noStore });
  }
}
