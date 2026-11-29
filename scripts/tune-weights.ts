/**
 * Conservative weight tuning from BGG user ratings (owner request 2026-11-28).
 * Input: the user's top 5 games. Success: their OTHER games rated >= 8 appear in the results.
 * Needs data/processed/engine_fixture.json and tune_fixture.json (pipeline/export_tune_cases.py).
 *
 * Conservative by design:
 *  1. The survey share of the score stays fixed (no survey data exists here); only the split of the
 *     remaining share between content / CF / quality is searched, so the games input cannot gain power.
 *  2. Each parameter is searched only in a band around its current value.
 *  3. Guards: a setting is rejected if, versus the current weights, results get more popular (median
 *     ratings of the top 10 +15%), cover less of the catalog (-10%), or get less diverse (-3%).
 *  4. The proposal moves only HALFWAY from the current weights to the best setting found.
 *  5. It is judged once on separate test users, with a paired bootstrap confidence interval.
 *   npm run tune [-- --cases 300]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { buildCatalogIndex, recommend, WEIGHTS, type CfEdge, type Game, type Weights } from "../lib/recommend";

type Case = { likes: number[]; targets: number[]; exclude: number[] };
const arg = (name: string, d: number) => (process.argv.includes(name) ? Number(process.argv[process.argv.indexOf(name) + 1]) : d);
const MAX_CASES = arg("--cases", Infinity);

const { games } = JSON.parse(readFileSync("data/processed/engine_fixture.json", "utf8")) as { games: Game[] };
const fx = JSON.parse(readFileSync("data/processed/tune_fixture.json", "utf8")) as { edges: [number, number, number][]; tune: Case[]; test: Case[] };
const tune = fx.tune.slice(0, MAX_CASES);
const test = fx.test.slice(0, MAX_CASES);
const index = buildCatalogIndex(games);
const byGame = new Map<number, CfEdge[]>();
for (const [gameId, neighborId, sim] of fx.edges) {
  const e = { gameId, neighborId, sim };
  for (const id of [gameId, neighborId]) (byGame.get(id) ?? byGame.set(id, []).get(id)!).push(e);
}

// ---- parameter space (everything not listed stays as in WEIGHTS) ----
interface Params {
  cfShare: number; // CF's share of (content + CF)
  quality: number; // quality component (share of the whole score)
  popularityPenalty: number;
  categories: number; // content sub-weight (mechanics stay 1.0)
  domains: number;
  numeric: number;
  rankExponent: number;
  mmrLambda: number;
}
const C = WEIGHTS.components;
const CURRENT: Params = {
  cfShare: C.cf / (C.content + C.cf),
  quality: C.quality,
  popularityPenalty: WEIGHTS.popularityPenalty,
  categories: WEIGHTS.content.categories,
  domains: WEIGHTS.content.domains,
  numeric: WEIGHTS.content.numeric,
  rankExponent: WEIGHTS.rankExponent,
  mmrLambda: WEIGHTS.mmr.lambda,
};
const BANDS: Record<keyof Params, [number, number]> = {
  cfShare: [0.3, 0.6],
  quality: [0.02, 0.08],
  popularityPenalty: [0.025, 0.075],
  categories: [0.25, 0.75],
  domains: [0.125, 0.375],
  numeric: [0.25, 0.75],
  rankExponent: [0.25, 0.75],
  mmrLambda: [0.6, 0.8],
};

function toWeights(p: Params): Weights {
  const survey = C.survey; // fixed: the survey keeps its share of the score
  const rest = 1 - survey - p.quality;
  return {
    ...WEIGHTS,
    components: { content: rest * (1 - p.cfShare), cf: rest * p.cfShare, survey, quality: p.quality },
    popularityPenalty: p.popularityPenalty,
    content: { ...WEIGHTS.content, categories: p.categories, domains: p.domains, numeric: p.numeric },
    rankExponent: p.rankExponent,
    mmr: { ...WEIGHTS.mmr, lambda: p.mmrLambda },
  };
}

// ---- evaluation ----
interface Result {
  p10: number[]; // per case: targets in top 10 / 10
  r30: number[]; // per case: targets in top 30 / min(targets, 30)
  hit10: number[];
  medianPop: number; // median BGG ratings of top-10 games (lower = more novel)
  coverage: number; // distinct games in all top-10 lists
  diversity: number; // mean (1 - mechanics Jaccard) within top 5
}
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
function jaccard(a: string[], b: string[]) {
  const A = new Set(a);
  const inter = b.filter((x) => A.has(x)).length;
  const union = new Set([...a, ...b]).size;
  return union ? inter / union : 0;
}

function evaluate(W: Weights, cases: Case[]): Result {
  const r: Result = { p10: [], r30: [], hit10: [], medianPop: 0, coverage: 0, diversity: 0 };
  const pops: number[] = [];
  const seen = new Set<number>();
  let div = 0;
  for (const c of cases) {
    const out = recommend(index, c.likes.flatMap((id) => byGame.get(id) ?? []), {
      likes: c.likes.map((gameId, i) => ({ gameId, rank: i + 1 })),
      exclude: c.exclude,
    }, W);
    const ids = out.results.map((x) => x.game.id);
    const T = new Set(c.targets);
    const in10 = ids.slice(0, 10).filter((id) => T.has(id)).length;
    r.p10.push(in10 / 10);
    r.r30.push(ids.filter((id) => T.has(id)).length / Math.min(T.size, 30));
    r.hit10.push(in10 > 0 ? 1 : 0);
    const top10 = out.results.slice(0, 10).map((x) => x.game);
    top10.forEach((g) => (pops.push(g.numRatings), seen.add(g.id)));
    const t5 = top10.slice(0, 5);
    let s = 0, n = 0;
    for (let i = 0; i < t5.length; i++) for (let j = i + 1; j < t5.length; j++) (s += 1 - jaccard(t5[i]!.mechanics, t5[j]!.mechanics)), n++;
    div += n ? s / n : 0;
  }
  r.medianPop = median(pops);
  r.coverage = seen.size;
  r.diversity = div / cases.length;
  return r;
}

const fmt = (r: Result) => ({
  "P@10": +mean(r.p10).toFixed(4),
  "R@30": +mean(r.r30).toFixed(4),
  "hit@10": +mean(r.hit10).toFixed(3),
  "median ratings (top 10)": r.medianPop,
  "distinct games (top 10)": r.coverage,
  "top-5 diversity": +r.diversity.toFixed(3),
});

// ---- coordinate search on the tune users ----
const t0 = performance.now();
const base = evaluate(toWeights(CURRENT), tune);
const guardOk = (r: Result) => r.medianPop <= base.medianPop * 1.15 && r.coverage >= base.coverage * 0.9 && r.diversity >= base.diversity * 0.97;
let best = { p: { ...CURRENT }, score: mean(base.p10), r: base };
console.error(`tune users: ${tune.length}, current P@10 ${mean(base.p10).toFixed(4)} (${((performance.now() - t0) / 1000).toFixed(0)}s per evaluation)`);
const tried: { param: string; value: number; "P@10": number; guard: string }[] = [];
for (let pass = 1; pass <= 2; pass++) {
  for (const key of Object.keys(BANDS) as (keyof Params)[]) {
    const [lo, hi] = BANDS[key];
    for (let k = 0; k < 5; k++) {
      const value = +(lo + ((hi - lo) * k) / 4).toFixed(4);
      if (Math.abs(value - best.p[key]) < 1e-9) continue;
      const p = { ...best.p, [key]: value };
      const r = evaluate(toWeights(p), tune);
      const score = mean(r.p10);
      const ok = guardOk(r);
      tried.push({ param: key, value, "P@10": +score.toFixed(4), guard: ok ? "ok" : "rejected" });
      if (ok && score > best.score + 1e-9) best = { p, score, r };
    }
    console.error(`pass ${pass} ${key}: best so far P@10 ${best.score.toFixed(4)} (${((performance.now() - t0) / 60000).toFixed(1)} min)`);
  }
}

// ---- conservative proposal: halfway from current to best ----
const half = Object.fromEntries(
  (Object.keys(CURRENT) as (keyof Params)[]).map((k) => [k, +(CURRENT[k] + 0.5 * (best.p[k] - CURRENT[k])).toFixed(4)]),
) as unknown as Params;

// ---- judge once on the test users ----
const testCur = evaluate(toWeights(CURRENT), test);
const testBest = evaluate(toWeights(best.p), test);
const testHalf = evaluate(toWeights(half), test);

function bootstrapDiff(a: number[], b: number[], iters = 2000): [number, number, number] {
  // paired: resample cases, mean of (b - a); deterministic LCG so the result is reproducible
  let seed = 12345;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const d = a.map((x, i) => b[i]! - x);
  const means: number[] = [];
  for (let it = 0; it < iters; it++) {
    let s = 0;
    for (let i = 0; i < d.length; i++) s += d[Math.floor(rand() * d.length)]!;
    means.push(s / d.length);
  }
  means.sort((x, y) => x - y);
  return [mean(d), means[Math.floor(iters * 0.025)]!, means[Math.floor(iters * 0.975)]!];
}
const [dHalf, loHalf, hiHalf] = bootstrapDiff(testCur.p10, testHalf.p10);
const [dBest, loBest, hiBest] = bootstrapDiff(testCur.p10, testBest.p10);

console.log(`\nWeight tuning from BGG ratings: input = top 5 games, target = other games rated >= 8.`);
console.log(`Tune users ${tune.length}, test users ${test.length}. Survey share fixed at ${C.survey}.\n`);
console.log("Parameters:");
console.table(Object.fromEntries((Object.keys(CURRENT) as (keyof Params)[]).map((k) => [k, { current: +CURRENT[k].toFixed(4), "best found": +best.p[k].toFixed(4), "proposal (halfway)": half[k] }])));
console.log("Test users (never seen by the search):");
console.table({ current: fmt(testCur), "best found": fmt(testBest), "proposal (halfway)": fmt(testHalf) });
console.log(`P@10 change, proposal vs current: ${dHalf >= 0 ? "+" : ""}${dHalf.toFixed(4)} (95% CI ${loHalf.toFixed(4)} to ${hiHalf.toFixed(4)})`);
console.log(`P@10 change, best vs current:     ${dBest >= 0 ? "+" : ""}${dBest.toFixed(4)} (95% CI ${loBest.toFixed(4)} to ${hiBest.toFixed(4)})`);
const adopt = loHalf > 0 && guardOk(testHalf);
console.log(`\nAdopt the proposal? ${adopt ? "YES: better on test users and within the guards." : "NO: not clearly better on test users, or outside the guards."}`);

const w = toWeights(half);
writeFileSync(
  "data/processed/tune_result.json",
  JSON.stringify({ adopt, current: CURRENT, best: best.p, proposal: half, proposalWeights: { components: w.components, popularityPenalty: w.popularityPenalty, content: w.content, rankExponent: w.rankExponent, mmr: w.mmr }, test: { current: fmt(testCur), best: fmt(testBest), proposal: fmt(testHalf) }, p10Diff: { proposal: [dHalf, loHalf, hiHalf], best: [dBest, loBest, hiBest] }, tried }, null, 2),
);
console.log("wrote data/processed/tune_result.json");
