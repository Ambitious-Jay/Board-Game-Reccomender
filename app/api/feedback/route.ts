/** POST /api/feedback — anonymous answer to one recommendation (no user id, no email). */
import { parseFeedback } from "@/lib/feedback";
import { sql } from "@/lib/server/db";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid JSON" }, { status: 400 });
  }
  const f = parseFeedback(body);
  if (typeof f === "string") return Response.json({ error: f }, { status: 400 });

  const db = sql();
  const position = f.shown.indexOf(f.gameId) + 1;
  try {
    await db.transaction([
      // The first answer for a results list stores its context; later answers reuse it.
      db`INSERT INTO feedback_sessions (session_id, variant, likes, survey, filters, shown)
         VALUES (${f.sessionId}, ${f.variant}, ${f.likes}::int[], ${JSON.stringify(f.survey)}::jsonb,
                 ${JSON.stringify(f.filters)}::jsonb, ${f.shown}::int[])
         ON CONFLICT (session_id) DO NOTHING`,
      f.response === null
        ? db`DELETE FROM feedback WHERE session_id = ${f.sessionId} AND recommended_game_id = ${f.gameId}`
        : db`INSERT INTO feedback (session_id, recommended_game_id, position, response)
             VALUES (${f.sessionId}, ${f.gameId}, ${position}, ${f.response})
             ON CONFLICT (session_id, recommended_game_id)
             DO UPDATE SET response = EXCLUDED.response, updated_at = now()`,
    ]);
    return Response.json({ ok: true });
  } catch (err) {
    console.error("feedback failed", err);
    return Response.json({ error: "could not save feedback" }, { status: 503 });
  }
}
