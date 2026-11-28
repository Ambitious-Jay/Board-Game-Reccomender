/**
 * Catalog index: IDF weights and per-game feature vectors. Build once per catalog (it is pure,
 * so the app can cache it at module level), then reuse for every request.
 */
import type { CfEdge, FeatureKind, Game } from "./types";
import type { Weights } from "./weights";

export type SparseVec = Map<string, number>;

export interface GameVectors {
  mechanic: SparseVec;
  category: SparseVec;
  domain: SparseVec;
  norm: Record<FeatureKind, number>;
  logPlaytime: number | null;
  weight: number | null;
  maxPlayersCapped: number | null;
  year: number | null;
}

export interface CatalogIndex {
  games: Map<number, Game>;
  vectors: Map<number, GameVectors>;
  idf: Record<FeatureKind, Map<string, number>>;
  docFreq: Record<FeatureKind, Map<string, number>>;
  size: number;
  logRatings: { min: number; max: number };
}

export const KINDS: FeatureKind[] = ["mechanic", "category", "domain"];

export function labelsOf(game: Game, kind: FeatureKind): string[] {
  return kind === "mechanic" ? game.mechanics : kind === "category" ? game.categories : game.domains;
}

export function typicalPlaytime(g: Game): number | null {
  return g.maxPlaytime ?? g.minPlaytime ?? null;
}

function vecNorm(v: SparseVec): number {
  let s = 0;
  for (const x of v.values()) s += x * x;
  return Math.sqrt(s);
}

export function buildCatalogIndex(games: Game[]): CatalogIndex {
  const docFreq = {
    mechanic: new Map<string, number>(),
    category: new Map<string, number>(),
    domain: new Map<string, number>(),
  };
  for (const g of games) {
    for (const kind of KINDS) {
      for (const label of new Set(labelsOf(g, kind))) {
        docFreq[kind].set(label, (docFreq[kind].get(label) ?? 0) + 1);
      }
    }
  }
  const n = games.length;
  const idf = { mechanic: new Map<string, number>(), category: new Map<string, number>(), domain: new Map<string, number>() };
  for (const kind of KINDS) {
    for (const [label, df] of docFreq[kind]) idf[kind].set(label, Math.log((n + 1) / (df + 1)) + 1);
  }

  const vectors = new Map<number, GameVectors>();
  let minLog = Infinity;
  let maxLog = -Infinity;
  for (const g of games) {
    const vecs = {} as Record<FeatureKind, SparseVec>;
    const norm = {} as Record<FeatureKind, number>;
    for (const kind of KINDS) {
      const v: SparseVec = new Map();
      for (const label of labelsOf(g, kind)) v.set(label, idf[kind].get(label) ?? 0);
      vecs[kind] = v;
      norm[kind] = vecNorm(v);
    }
    const pt = typicalPlaytime(g);
    vectors.set(g.id, {
      ...vecs,
      norm,
      logPlaytime: pt && pt > 0 ? Math.log(pt) : null,
      weight: g.weight,
      maxPlayersCapped: g.maxPlayers ? Math.min(g.maxPlayers, 8) : null,
      year: g.year,
    });
    const lr = Math.log(Math.max(g.numRatings, 1));
    minLog = Math.min(minLog, lr);
    maxLog = Math.max(maxLog, lr);
  }

  return {
    games: new Map(games.map((g) => [g.id, g])),
    vectors,
    idf,
    docFreq,
    size: n,
    logRatings: { min: minLog, max: maxLog },
  };
}

/** A profile is a weighted average of game vectors (weights sum to 1). */
export interface Profile {
  mechanic: SparseVec;
  category: SparseVec;
  domain: SparseVec;
  norm: Record<FeatureKind, number>;
  logPlaytime: number | null;
  weight: number | null;
  maxPlayersCapped: number | null;
  year: number | null;
}

export function buildProfile(index: CatalogIndex, members: { gameId: number; w: number }[]): Profile {
  const acc = { mechanic: new Map<string, number>(), category: new Map<string, number>(), domain: new Map<string, number>() };
  const num = { logPlaytime: [0, 0], weight: [0, 0], maxPlayersCapped: [0, 0], year: [0, 0] } as Record<string, [number, number]>;
  for (const { gameId, w } of members) {
    const v = index.vectors.get(gameId);
    if (!v) continue;
    for (const kind of KINDS) {
      for (const [label, x] of v[kind]) acc[kind].set(label, (acc[kind].get(label) ?? 0) + w * x);
    }
    for (const key of Object.keys(num)) {
      const value = v[key as keyof GameVectors] as number | null;
      if (value !== null && value !== undefined) {
        num[key]![0] += w * value;
        num[key]![1] += w;
      }
    }
  }
  const mean = (k: string) => (num[k]![1] > 0 ? num[k]![0] / num[k]![1] : null);
  return {
    ...acc,
    norm: { mechanic: vecNorm(acc.mechanic), category: vecNorm(acc.category), domain: vecNorm(acc.domain) },
    logPlaytime: mean("logPlaytime"),
    weight: mean("weight"),
    maxPlayersCapped: mean("maxPlayersCapped"),
    year: mean("year"),
  };
}

function cosine(a: SparseVec, aNorm: number, b: SparseVec, bNorm: number): number | null {
  // a = candidate, b = profile. If the profile has no labels of this kind, the kind is not comparable
  // (skip it). If only the candidate has none, it shares nothing: 0, not "skip" (else it would get a free pass).
  if (bNorm === 0) return null;
  if (aNorm === 0) return 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [label, x] of small) {
    const y = large.get(label);
    if (y !== undefined) dot += x * y;
  }
  return dot / (aNorm * bNorm);
}

function closeness(a: number | null, b: number | null, scale: number): number | null {
  if (a === null || b === null) return null;
  return Math.max(0, 1 - Math.abs(a - b) / scale);
}

/** Weighted mean over the parts that are not null. Returns 0 if no part is available. */
function weightedMean(parts: [number | null, number][]): number {
  let s = 0;
  let w = 0;
  for (const [v, wt] of parts) {
    if (v === null || wt <= 0) continue;
    s += v * wt;
    w += wt;
  }
  return w > 0 ? s / w : 0;
}

/** Content similarity of one game to a profile (or to another game's profile), 0..1. */
export function contentSim(index: CatalogIndex, profile: Profile, gameId: number, W: Weights): number {
  const v = index.vectors.get(gameId);
  if (!v) return 0;
  const numeric = weightedMean([
    [closeness(v.weight, profile.weight, W.numericScale.weight), W.numeric.weight],
    [closeness(v.logPlaytime, profile.logPlaytime, W.numericScale.playtimeLogRatio), W.numeric.playtime],
    [closeness(v.maxPlayersCapped, profile.maxPlayersCapped, W.numericScale.maxPlayers), W.numeric.maxPlayers],
    [closeness(v.year, profile.year, W.numericScale.year), W.numeric.year],
  ]);
  return weightedMean([
    [cosine(v.mechanic, v.norm.mechanic, profile.mechanic, profile.norm.mechanic), W.content.mechanics],
    [cosine(v.category, v.norm.category, profile.category, profile.norm.category), W.content.categories],
    [cosine(v.domain, v.norm.domain, profile.domain, profile.norm.domain), W.content.domains],
    [numeric, W.content.numeric],
  ]);
}

/** Game-to-game content similarity (used by MMR and the dismissal penalty). */
export function gameGameContentSim(index: CatalogIndex, a: number, b: number, W: Weights): number {
  return contentSim(index, buildProfile(index, [{ gameId: a, w: 1 }]), b, W);
}

/** Symmetric CF lookup built from the edges the caller fetched. */
export type CfLookup = (a: number, b: number) => number;

export function buildCfLookup(edges: CfEdge[]): CfLookup {
  const m = new Map<number, Map<number, number>>();
  const put = (a: number, b: number, s: number) => {
    let row = m.get(a);
    if (!row) m.set(a, (row = new Map()));
    row.set(b, Math.max(row.get(b) ?? 0, s));
  };
  for (const e of edges) {
    if (!(e.sim > 0)) continue;
    put(e.gameId, e.neighborId, e.sim);
    put(e.neighborId, e.gameId, e.sim);
  }
  return (a, b) => m.get(a)?.get(b) ?? 0;
}
