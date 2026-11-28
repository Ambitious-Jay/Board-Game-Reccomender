/**
 * Explanations (PLAN.md 8.7). Built only from facts the engine measured:
 * labels the candidate really shares with named user games, survey dimensions that really match,
 * and a CF source only when CF really contributed. Never claim anything else.
 */
import { KINDS, labelsOf, type CatalogIndex, type CfLookup } from "./catalog";
import { surveyPhrase, type SurveyFit, type SurveyDim } from "./survey";
import type { Explanation, FeatureKind, Game, RankedGame, SharedFeature, SurveyAnswers } from "./types";
import type { Weights } from "./weights";

export interface ExplainContext {
  index: CatalogIndex;
  likes: (RankedGame & { w: number })[];
  survey?: SurveyAnswers;
  cf: CfLookup;
  W: Weights;
  /** Median closeness per survey dimension over all candidates (see recommend.ts). */
  surveyBaseline?: Partial<Record<SurveyDim, number>>;
}

export interface Contributions {
  content: number; // weighted, already multiplied by the component weight
  cf: number;
  survey: number;
  surveyFit?: SurveyFit;
}

function joinAnd(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function rankRef(ctx: ExplainContext, rank: number): string {
  const like = ctx.likes.find((l) => l.rank === rank);
  const name = like ? ctx.index.games.get(like.gameId)?.name : undefined;
  return name ? `#${rank} ${name}` : `#${rank}`;
}

export function sharedFeatures(ctx: ExplainContext, game: Game): SharedFeature[] {
  const scored: (SharedFeature & { score: number })[] = [];
  for (const kind of KINDS) {
    for (const label of labelsOf(game, kind)) {
      let wsum = 0;
      const ranks: number[] = [];
      for (const like of ctx.likes) {
        const g = ctx.index.games.get(like.gameId);
        if (g && labelsOf(g, kind).includes(label)) {
          wsum += like.w;
          ranks.push(like.rank);
        }
      }
      if (ranks.length === 0) continue;
      const idf = ctx.index.idf[kind].get(label) ?? 0;
      scored.push({ label, kind, ranks: ranks.sort((a, b) => a - b), score: idf * wsum * ctx.W.explain.kindWeight[kind as FeatureKind] });
    }
  }
  scored.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
  return scored.slice(0, ctx.W.explain.maxSharedFeatures).map(({ score: _s, ...f }) => f);
}

/** Domains are broad BGG groups; "Shares Family" reads badly, so name them as a genre. */
function featureText(f: SharedFeature): string {
  return f.kind === "domain" ? `the ${f.label} genre` : f.label;
}

function ranksText(ctx: ExplainContext, ranks: number[]): string {
  return `your ${joinAnd(ranks.slice(0, 3).map((r) => rankRef(ctx, r)))}`;
}

/**
 * Exact wording: only claim "A and B with your #x" for games that have BOTH labels.
 * If no user game has both, name each label with its own games.
 */
function sharedPhrase(ctx: ExplainContext, shared: SharedFeature[]): string | null {
  const [a, b] = shared;
  if (!a) return null;
  if (!b) return `Shares ${featureText(a)} with ${ranksText(ctx, a.ranks)}`;
  const both = a.ranks.filter((r) => b.ranks.includes(r));
  if (both.length > 0) return `Shares ${featureText(a)} and ${featureText(b)} with ${ranksText(ctx, both)}`;
  return `Shares ${featureText(a)} with ${ranksText(ctx, a.ranks)}, and ${featureText(b)} with ${ranksText(ctx, b.ranks)}`;
}

export function explain(ctx: ExplainContext, game: Game, c: Contributions): Explanation {
  const W = ctx.W;
  const shared = sharedFeatures(ctx, game);
  const reasons: { text: string; weight: number }[] = [];

  const sp = sharedPhrase(ctx, shared);
  if (sp) reasons.push({ text: sp, weight: c.content });

  // Survey matches.
  const surveyMatches: string[] = [];
  if (ctx.survey && c.surveyFit) {
    const dims = Object.entries(c.surveyFit.dims) as [SurveyDim, number][];
    for (const [dim, closeness] of dims) {
      if (closeness < W.explain.surveyMinCloseness || W.survey[dim] <= 0) continue;
      // Only mention a match that sets this game apart from the typical candidate.
      if (closeness - (ctx.surveyBaseline?.[dim] ?? 0) < W.explain.surveyMinLift) continue;
      const phrase = surveyPhrase(dim, ctx.survey);
      if (phrase) surveyMatches.push(phrase);
    }
    if (surveyMatches.length > 0) {
      reasons.push({ text: `Matches your preference for ${joinAnd(surveyMatches)}`, weight: c.survey });
    }
  }

  // CF: name the user game with the largest weighted similarity, only if CF contributed meaningfully.
  let cfSource: Explanation["cfSource"];
  const positive = Math.max(c.content, 0) + Math.max(c.cf, 0) + Math.max(c.survey, 0);
  if (positive > 0 && c.cf / positive >= W.explain.cfMinShare) {
    let best: { like: (typeof ctx.likes)[number]; s: number } | undefined;
    for (const like of ctx.likes) {
      const s = ctx.cf(like.gameId, game.id);
      if (s >= W.explain.cfMinSim && (!best || like.w * s > best.like.w * best.s)) best = { like, s };
    }
    if (best) {
      const name = ctx.index.games.get(best.like.gameId)?.name ?? `your #${best.like.rank}`;
      cfSource = { gameId: best.like.gameId, name, rank: best.like.rank };
      reasons.push({ text: `Players who rate ${name} highly also tend to rate this highly`, weight: c.cf });
    }
  }

  reasons.sort((a, b) => b.weight - a.weight);
  const texts = reasons.map((r) => r.text);
  const headline =
    texts[0] ??
    // Fallback stays vague on purpose: no specific shared label, survey match, or CF signal qualified.
    "Similar overall to the games on your list";
  if (texts.length === 0) texts.push(headline);

  return { headline, reasons: texts, sharedFeatures: shared, surveyMatches, cfSource };
}
