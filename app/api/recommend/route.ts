/** POST /api/recommend — runs the deterministic engine (no AI/LLM calls) on our own data. */
import { parseRecommendRequest, type RecommendResponse } from "@/lib/api";
import { recommend, summarizeTraits, weightsFor } from "@/lib/recommend";
import { getCatalogIndex, getCfEdges } from "@/lib/server/catalog";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid JSON" }, { status: 400 });
  }
  const input = parseRecommendRequest(body);
  if (typeof input === "string") return Response.json({ error: input }, { status: 400 });

  try {
    const t0 = performance.now();
    const index = await getCatalogIndex();
    const t1 = performance.now();
    const edges = await getCfEdges([...input.likes.map((l) => l.gameId), ...(input.dismissed ?? [])]);
    const t2 = performance.now();
    const W = weightsFor(input.variant);
    const out = recommend(index, edges, input, W);
    const traits = summarizeTraits(index, input.likes, W);
    const t3 = performance.now();

    const response: RecommendResponse = {
      results: out.results.map((r) => ({
        game: {
          id: r.game.id,
          name: r.game.name,
          year: r.game.year,
          minPlayers: r.game.minPlayers,
          maxPlayers: r.game.maxPlayers,
          minPlaytime: r.game.minPlaytime,
          maxPlaytime: r.game.maxPlaytime,
          weight: r.game.weight,
          imageUrl: r.game.imageUrl,
          rank: r.game.rank,
        },
        explanation: r.explanation,
        ...(input.debug ? { breakdown: r.breakdown, score: r.score } : {}),
      })),
      sharedTraits: traits.shared.map((t) => t.label),
      candidatesAfterFilters: out.candidatesAfterFilters,
      warnings: out.warnings,
      variant: input.variant ?? "default",
      ...(input.debug
        ? {
            effectiveWeights: out.effectiveWeights,
            timingMs: { catalog: Math.round(t1 - t0), edges: Math.round(t2 - t1), engine: Math.round(t3 - t2) },
          }
        : {}),
    };
    return Response.json(response);
  } catch (err) {
    console.error("recommend failed", err);
    return Response.json({ error: "recommendations are unavailable, try again in a moment" }, { status: 503 });
  }
}
