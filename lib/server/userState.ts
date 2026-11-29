/** Load and save one user's profiles. Every query is scoped by the session's user id. */
import { randomUUID } from "node:crypto";
import { DEFAULT_PROFILE_NAME, newProfile, type AppState, type Profile, type SaveStateBody } from "@/lib/accountState";
import { sql } from "./db";

interface StoredAnswers {
  survey?: Profile["survey"];
  surveyDone?: boolean;
  filters?: Profile["filters"];
  filtersTouched?: boolean;
}

export async function loadState(userId: string): Promise<AppState> {
  const db = sql();
  const [profiles, games, dismissed] = (await Promise.all([
    db`SELECT id, name, answers, is_active FROM profiles WHERE user_id = ${userId} ORDER BY position, created_at`,
    db`SELECT pg.profile_id, g.id, g.name, g.year, g.min_players, g.max_players, pg.why_tags
       FROM profile_games pg
       JOIN profiles p ON p.id = pg.profile_id AND p.user_id = ${userId}
       JOIN games g ON g.id = pg.game_id
       ORDER BY pg.rank`,
    db`SELECT pd.profile_id, pd.game_id FROM profile_dismissals pd
       JOIN profiles p ON p.id = pd.profile_id AND p.user_id = ${userId}
       ORDER BY pd.created_at`,
  ])) as [
    { id: string; name: string; answers: StoredAnswers; is_active: boolean }[],
    { profile_id: string; id: number; name: string; year: number | null; min_players: number | null; max_players: number | null; why_tags: string[] }[],
    { profile_id: string; game_id: number }[],
  ];

  if (profiles.length === 0) {
    const p = newProfile(DEFAULT_PROFILE_NAME, randomUUID());
    return { version: 2, profiles: [p], activeId: p.id };
  }
  const list: Profile[] = profiles.map((row) => ({
    id: row.id,
    name: row.name,
    likes: games
      .filter((g) => g.profile_id === row.id)
      .map((g) => ({ id: g.id, name: g.name, year: g.year, minPlayers: g.min_players, maxPlayers: g.max_players, whyTags: g.why_tags })),
    survey: { likesMost: [], ...(row.answers.survey ?? {}) },
    surveyDone: row.answers.surveyDone ?? false,
    filters: row.answers.filters ?? {},
    filtersTouched: row.answers.filtersTouched ?? false,
    dismissed: dismissed.filter((d) => d.profile_id === row.id).map((d) => d.game_id),
  }));
  const active = profiles.find((p) => p.is_active)?.id ?? list[0]!.id;
  return { version: 2, profiles: list, activeId: active };
}

/**
 * Replace the user's profiles in one transaction. A profile id that already belongs to ANOTHER user
 * is never updated (ON CONFLICT ... WHERE), and child rows are only written for profiles owned by
 * this user (JOIN on user_id), so a forged id cannot touch someone else's data.
 * Unknown game ids are skipped, not errors.
 */
export async function saveState(userId: string, body: SaveStateBody): Promise<void> {
  const db = sql();
  const ids = body.profiles.map((p) => p.id);
  const profilesJson = JSON.stringify(
    body.profiles.map((p, i) => ({
      id: p.id,
      name: p.name,
      position: i + 1,
      active: p.id === body.activeId,
      answers: { survey: p.survey, surveyDone: p.surveyDone, filters: p.filters, filtersTouched: p.filtersTouched },
    })),
  );
  const likesJson = JSON.stringify(
    body.profiles.flatMap((p) => p.likes.map((l, i) => ({ profileId: p.id, gameId: l.gameId, rank: i + 1, whyTags: l.whyTags }))),
  );
  const dismissedJson = JSON.stringify(body.profiles.flatMap((p) => p.dismissed.map((gameId) => ({ profileId: p.id, gameId }))));

  await db.transaction([
    db`DELETE FROM profiles WHERE user_id = ${userId} AND NOT (id = ANY(${ids}::uuid[]))`,
    db`INSERT INTO profiles (id, user_id, name, position, answers, is_active)
       SELECT (x->>'id')::uuid, ${userId}::uuid, x->>'name', (x->>'position')::int, x->'answers', (x->>'active')::boolean
       FROM jsonb_array_elements(${profilesJson}::jsonb) AS x
       ON CONFLICT (id) DO UPDATE
         SET name = EXCLUDED.name, position = EXCLUDED.position, answers = EXCLUDED.answers,
             is_active = EXCLUDED.is_active, updated_at = now()
         WHERE profiles.user_id = EXCLUDED.user_id`,
    db`DELETE FROM profile_games WHERE profile_id IN (SELECT id FROM profiles WHERE user_id = ${userId})`,
    db`INSERT INTO profile_games (profile_id, game_id, rank, why_tags)
       SELECT p.id, (x->>'gameId')::int, (x->>'rank')::int, ARRAY(SELECT jsonb_array_elements_text(x->'whyTags'))
       FROM jsonb_array_elements(${likesJson}::jsonb) AS x
       JOIN profiles p ON p.id = (x->>'profileId')::uuid AND p.user_id = ${userId}
       JOIN games g ON g.id = (x->>'gameId')::int`,
    db`DELETE FROM profile_dismissals
       WHERE profile_id IN (SELECT id FROM profiles WHERE user_id = ${userId})`,
    db`INSERT INTO profile_dismissals (profile_id, game_id)
       SELECT p.id, (x->>'gameId')::int
       FROM jsonb_array_elements(${dismissedJson}::jsonb) AS x
       JOIN profiles p ON p.id = (x->>'profileId')::uuid AND p.user_id = ${userId}
       JOIN games g ON g.id = (x->>'gameId')::int
       ON CONFLICT DO NOTHING`,
  ]);
}

/** Delete the user's own rows. The neon_auth."user" FK cascades too; this is belt and braces. */
export async function deleteUserData(userId: string): Promise<void> {
  await sql()`DELETE FROM profiles WHERE user_id = ${userId}`; // cascades to profile_games / profile_dismissals
}

/** Last-resort account removal if Neon Auth's deleteUser is not allowed: remove the user row (cascades). */
export async function deleteAuthUserRow(userId: string): Promise<void> {
  await sql()`DELETE FROM neon_auth."user" WHERE id = ${userId}`;
}
