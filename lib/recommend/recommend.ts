/**
 * The recommender (PLAN.md section 8). Pure and deterministic: same input -> same output.
 * No AI/LLM calls, no I/O. The caller loads the catalog and the CF edges.
 */
import {
  buildCfLookup,
  buildProfile,
  contentSim,
  gameGameContentSim,
  typicalPlaytime,
  type CatalogIndex,
  type CfLookup,
} from "./catalog";
import { explain, type ExplainContext } from "./explain";
import { surveyFit, surveyIsUsable, type SurveyDim, type SurveyFit } from "./survey";
import type {
  CfEdge,
  ComponentWeights,
  Filters,
  Game,
  RankedGame,
  Recommendation,
  RecommendInput,
  RecommendOutput,
  ScoreBreakdown,
} from "./types";
import { WEIGHTS, type Weights } from "./weights";

export const MIN_LIKES = 1; // owner decision 2026-11-28: one favorite is enough (was 3)
export const MAX_LIKES = 10;

/** w_i = 1 / rank^exponent, normalized to sum 1. Ranks are re-numbered 1..n in the given order. */
export function rankWeights(likes: RankedGame[], W: Weights = WEIGHTS): (RankedGame & { w: number })[] {
  const sorted = [...likes].sort((a, b) => a.rank - b.rank || a.gameId - b.gameId);
  const raw = sorted.map((_, i) => 1 / Math.pow(i + 1, W.rankExponent));
  const total = raw.reduce((a, b) => a + b, 0);
  return sorted.map((l, i) => ({ gameId: l.gameId, rank: i + 1, w: raw[i]! / total }));
}

/**
 * Hard filters, applied before scoring. Unknown playtime/complexity pass.
 * Players: the game must support at least one group size in [minPlayers, maxPlayers]. Support must be
 * shown by the data: a missing game max means max = min (in this data the missing-max games are
 * mostly 2-player games such as Kodama Duo); missing both fails a player filter.
 * Playtime: the game's typical playtime must be in [minPlaytime, maxPlaytime], with a tolerance.
 */
export function passesFilters(g: Game, f: Filters | undefined, W: Weights = WEIGHTS): boolean {
  if (!f) return true;
  if (f.minPlayers !== undefined || f.maxPlayers !== undefined) {
    const lo = f.minPlayers ?? f.maxPlayers!;
    const hi = f.maxPlayers ?? f.minPlayers!;
    const min = g.minPlayers ?? g.maxPlayers;
    const max = g.maxPlayers ?? g.minPlayers;
    if (min === null || max === null) return false;
    if (min > hi || max < lo) return false; // the two ranges must overlap
  }
  const pt = typicalPlaytime(g);
  if (pt !== null) {
    const tol = W.filters.playtimeTolerance;
    if (f.maxPlaytime !== undefined && pt > f.maxPlaytime * (1 + tol)) return false;
    if (f.minPlaytime !== undefined && pt < f.minPlaytime * (1 - tol)) return false;
  }
  if (f.maxComplexity !== undefined && g.weight !== null && g.weight > f.maxComplexity + W.filters.complexityTolerance) {
    return false;
  }
  return true;
}

export function effectiveWeights(hasSurvey: boolean, W: Weights = WEIGHTS): ComponentWeights {
  const c = { ...W.components, survey: hasSurvey ? W.components.survey : 0 };
  const total = c.content + c.cf + c.survey + c.quality;
  return { content: c.content / total, cf: c.cf / total, survey: c.survey / total, quality: c.quality / total };
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Median closeness of each survey dimension over all candidates that passed the filters. */
function surveyBaseline(rows: { fit?: SurveyFit }[]): Partial<Record<SurveyDim, number>> {
  const byDim = new Map<SurveyDim, number[]>();
  for (const r of rows) {
    for (const [dim, v] of Object.entries(r.fit?.dims ?? {}) as [SurveyDim, number][]) {
      if (!byDim.has(dim)) byDim.set(dim, []);
      byDim.get(dim)!.push(v);
    }
  }
  const out: Partial<Record<SurveyDim, number>> = {};
  for (const [dim, vals] of byDim) {
    vals.sort((a, b) => a - b);
    const mid = Math.floor(vals.length / 2);
    out[dim] = vals.length % 2 ? vals[mid]! : (vals[mid - 1]! + vals[mid]!) / 2;
  }
  return out;
}

interface Scored {
  game: Game;
  b: ScoreBreakdown;
  fit?: SurveyFit;
}

/** Maximal Marginal Relevance on the pool. Relevance is the score rescaled to 0..1 within the pool. */
function mmr(index: CatalogIndex, pool: Scored[], W: Weights): Scored[] {
  if (pool.length <= 1) return pool;
  const hi = pool[0]!.b.preMmrScore;
  const lo = pool[pool.length - 1]!.b.preMmrScore;
  const rel = (s: Scored) => (hi > lo ? (s.b.preMmrScore - lo) / (hi - lo) : 1);
  const simCache = new Map<string, number>();
  const sim = (a: number, b: number) => {
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    let v = simCache.get(key);
    if (v === undefined) simCache.set(key, (v = gameGameContentSim(index, a, b, W)));
    return v;
  };
  const left = [...pool];
  const out: Scored[] = [];
  const lambda = W.mmr.lambda;
  while (left.length > 0) {
    let bestI = 0;
    let bestV = -Infinity;
    for (let i = 0; i < left.length; i++) {
      const s = left[i]!;
      const maxSim = out.length ? Math.max(...out.map((o) => sim(o.game.id, s.game.id))) : 0;
      const v = lambda * rel(s) - (1 - lambda) * maxSim;
      if (v > bestV + 1e-12) {
        bestV = v;
        bestI = i;
      }
    }
    out.push(left.splice(bestI, 1)[0]!);
  }
  return out;
}

export function recommend(
  index: CatalogIndex,
  cfEdges: CfEdge[],
  input: RecommendInput,
  W: Weights = WEIGHTS,
): RecommendOutput {
  const warnings: string[] = [];
  const known = input.likes.filter((l) => index.games.has(l.gameId));
  if (known.length < input.likes.length) warnings.push(`${input.likes.length - known.length} liked game(s) not in catalog; ignored`);
  if (known.length < MIN_LIKES) warnings.push("no liked games in the catalog; results are only popularity and survey");
  const likes = rankWeights(known.slice(0, MAX_LIKES), W);
  const dismissed = (input.dismissed ?? []).filter((id) => index.games.has(id));
  const exclude = new Set([...likes.map((l) => l.gameId), ...dismissed, ...(input.exclude ?? [])]);

  const hasSurvey = surveyIsUsable(input.survey, W);
  const ew = effectiveWeights(hasSurvey, W);
  const cf: CfLookup = buildCfLookup(cfEdges);
  const profile = buildProfile(index, likes.map((l) => ({ gameId: l.gameId, w: l.w })));
  const likedFamilies = new Set(likes.map((l) => index.games.get(l.gameId)!.family).filter((f): f is string => !!f));
  const dismissedProfiles = dismissed.map((id) => ({ id, profile: buildProfile(index, [{ gameId: id, w: 1 }]) }));

  // 1. Hard filters, then raw components.
  const rows: { game: Game; content: number; cf: number; fit?: SurveyFit }[] = [];
  for (const game of index.games.values()) {
    if (exclude.has(game.id) || game.numRatings < W.minRatingsToRecommend || !passesFilters(game, input.filters, W)) continue;
    let cfRaw = 0;
    for (const l of likes) cfRaw += l.w * cf(l.gameId, game.id);
    rows.push({
      game,
      content: contentSim(index, profile, game.id, W),
      cf: cfRaw,
      fit: hasSurvey ? surveyFit(game, input.survey!, W) : undefined,
    });
  }
  if (rows.length === 0) {
    warnings.push("no games pass the filters");
    return { results: [], effectiveWeights: ew, candidatesAfterFilters: 0, warnings };
  }

  // 2. Normalize content and CF by their max over the candidates, so the component weights are comparable.
  const maxContent = Math.max(...rows.map((r) => r.content)) || 1;
  const maxCf = Math.max(...rows.map((r) => r.cf)) || 1;
  const { min: lrMin, max: lrMax } = index.logRatings;
  // Per dismissed game: max CF sim to any candidate. If a dismissed game has no CF edges,
  // its penalty uses content similarity only (otherwise an identical game would get half the penalty).
  const cfDismissMax = new Map(dismissed.map((d) => [d, Math.max(0, ...rows.map((r) => cf(d, r.game.id)))]));

  const scored: Scored[] = rows.map((r) => {
    const g = r.game;
    const content = r.content / maxContent;
    const cfN = r.cf / maxCf;
    const survey = r.fit?.fit ?? 0;
    const quality = g.bayesRating === null ? 0 : clamp01((g.bayesRating - W.quality.low) / (W.quality.high - W.quality.low));
    const popularity = lrMax > lrMin ? (Math.log(Math.max(g.numRatings, 1)) - lrMin) / (lrMax - lrMin) : 0;
    let dismissal = 0;
    for (const d of dismissedProfiles) {
      const content = contentSim(index, d.profile, g.id, W);
      const cfMax = cfDismissMax.get(d.id)!;
      const s =
        cfMax > 0
          ? W.dismissalContentShare * content + (1 - W.dismissalContentShare) * (cf(d.id, g.id) / cfMax)
          : content;
      dismissal = Math.max(dismissal, s);
    }
    const family = g.family !== null && likedFamilies.has(g.family) ? 1 : 0;
    const total =
      ew.content * content +
      ew.cf * cfN +
      ew.survey * survey +
      ew.quality * quality -
      W.popularityPenalty * popularity -
      W.dismissalPenalty * dismissal -
      W.familyPenalty * family;
    return {
      game: g,
      fit: r.fit,
      b: { content, cf: cfN, survey, quality, popularity, dismissal, family, rawContent: r.content, rawCf: r.cf, preMmrScore: total, total },
    };
  });

  // 3. Top pool, then MMR for diversity.
  scored.sort((a, b) => b.b.preMmrScore - a.b.preMmrScore || a.game.id - b.game.id);
  const pool = mmr(index, scored.slice(0, W.mmr.poolSize), W);

  // 4. Explanations.
  const ctx: ExplainContext = { index, likes, survey: input.survey, cf, W, surveyBaseline: surveyBaseline(rows) };
  const results: Recommendation[] = pool.map((s) => ({
    game: s.game,
    score: s.b.total,
    breakdown: s.b,
    explanation: explain(ctx, s.game, {
      content: ew.content * s.b.content,
      cf: ew.cf * s.b.cf,
      survey: ew.survey * s.b.survey,
      surveyFit: s.fit,
    }),
  }));

  return { results, effectiveWeights: ew, candidatesAfterFilters: rows.length, warnings };
}
