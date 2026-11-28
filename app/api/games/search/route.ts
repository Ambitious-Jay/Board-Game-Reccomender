/** GET /api/games/search?q=... — autocomplete against our own catalog (pg_trgm + ILIKE). */
import type { GameSummary, SearchResponse } from "@/lib/api";
import { sql } from "@/lib/server/db";

export async function GET(request: Request) {
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 60);
  if (q.length < 2) return Response.json({ games: [] } satisfies SearchResponse);

  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const prefix = `${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  try {
    const rows = (await sql()`
      SELECT id, name, year, min_players, max_players
      FROM games
      WHERE name ILIKE ${like} OR name % ${q}
      ORDER BY (name ILIKE ${prefix}) DESC, similarity(name, ${q}) DESC, num_ratings DESC
      LIMIT 8`) as { id: number; name: string; year: number | null; min_players: number | null; max_players: number | null }[];
    const games: GameSummary[] = rows.map((r) => ({
      id: r.id,
      name: r.name,
      year: r.year,
      minPlayers: r.min_players,
      maxPlayers: r.max_players,
    }));
    return Response.json({ games } satisfies SearchResponse);
  } catch (err) {
    console.error("search failed", err);
    return Response.json({ error: "search is unavailable, try again in a moment" }, { status: 503 });
  }
}
