/** Load and save one user's state. All queries are scoped by the session's user id. */
import type { AppState, SaveStateBody } from "@/lib/accountState";
import { EMPTY_STATE } from "@/lib/accountState";
import { sql } from "./db";

interface StoredAnswers {
  survey: AppState["survey"];
  surveyDone: boolean;
  filters: AppState["filters"];
  filtersTouched: boolean;
}

export async function loadState(userId: string): Promise<AppState> {
  const db = sql();
  const [likes, answers, dismissed] = await Promise.all([
    db`SELECT g.id, g.name, g.year, g.min_players, g.max_players, s.why_tags
       FROM saved_games s JOIN games g ON g.id = s.game_id
       WHERE s.user_id = ${userId} ORDER BY s.rank`,
    db`SELECT answers FROM survey_answers WHERE user_id = ${userId}`,
    db`SELECT game_id FROM dismissals WHERE user_id = ${userId} ORDER BY created_at`,
  ]) as [
    { id: number; name: string; year: number | null; min_players: number | null; max_players: number | null; why_tags: string[] }[],
    { answers: StoredAnswers }[],
    { game_id: number }[],
  ];
  const a = answers[0]?.answers;
  return {
    ...EMPTY_STATE,
    likes: likes.map((r) => ({
      id: r.id,
      name: r.name,
      year: r.year,
      minPlayers: r.min_players,
      maxPlayers: r.max_players,
      whyTags: r.why_tags,
    })),
    survey: { likesMost: [], ...(a?.survey ?? {}) },
    surveyDone: a?.surveyDone ?? false,
    filters: a?.filters ?? {},
    filtersTouched: a?.filtersTouched ?? false,
    dismissed: dismissed.map((d) => d.game_id),
  };
}

/** Replace the user's saved state in one transaction. Unknown game ids are skipped, not errors. */
export async function saveState(userId: string, body: SaveStateBody): Promise<void> {
  const db = sql();
  const likesJson = JSON.stringify(body.likes.map((l, i) => ({ gameId: l.gameId, rank: i + 1, whyTags: l.whyTags })));
  const answers: StoredAnswers = {
    survey: body.survey,
    surveyDone: body.surveyDone,
    filters: body.filters,
    filtersTouched: body.filtersTouched,
  };
  await db.transaction([
    db`DELETE FROM saved_games WHERE user_id = ${userId}`,
    db`INSERT INTO saved_games (user_id, game_id, rank, why_tags)
       SELECT ${userId}::uuid, (x->>'gameId')::int, (x->>'rank')::int,
              ARRAY(SELECT jsonb_array_elements_text(x->'whyTags'))
       FROM jsonb_array_elements(${likesJson}::jsonb) AS x
       JOIN games g ON g.id = (x->>'gameId')::int`,
    db`INSERT INTO survey_answers (user_id, answers, updated_at)
       VALUES (${userId}, ${JSON.stringify(answers)}::jsonb, now())
       ON CONFLICT (user_id) DO UPDATE SET answers = EXCLUDED.answers, updated_at = now()`,
    db`DELETE FROM dismissals WHERE user_id = ${userId} AND NOT (game_id = ANY(${body.dismissed}::int[]))`,
    db`INSERT INTO dismissals (user_id, game_id)
       SELECT ${userId}::uuid, d FROM unnest(${body.dismissed}::int[]) AS d
       JOIN games g ON g.id = d
       ON CONFLICT DO NOTHING`,
  ]);
}

/** Delete the user's own rows. The neon_auth."user" FK cascades too; this is belt and braces. */
export async function deleteUserData(userId: string): Promise<void> {
  const db = sql();
  await db.transaction([
    db`DELETE FROM saved_games WHERE user_id = ${userId}`,
    db`DELETE FROM survey_answers WHERE user_id = ${userId}`,
    db`DELETE FROM dismissals WHERE user_id = ${userId}`,
  ]);
}

/** Last-resort account removal if Neon Auth's deleteUser is not allowed: remove the user row (cascades). */
export async function deleteAuthUserRow(userId: string): Promise<void> {
  await sql()`DELETE FROM neon_auth."user" WHERE id = ${userId}`;
}
