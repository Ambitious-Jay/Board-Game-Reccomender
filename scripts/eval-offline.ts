/**
 * Offline hold-out test of the FULL engine (PLAN.md section 12): content-only vs CF-only vs hybrid,
 * plus the category-weight variants for the genre over-reliance check.
 * Needs data/processed/engine_fixture.json (export_fixture.py) and eval_fixture.json (export_eval_cases.py).
 *   npm run eval:offline [-- --cases 300]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { buildCatalogIndex, recommend, weightsFor, type CfEdge, type Game, type VariantName } from "../lib/recommend";

const casesArg = process.argv.indexOf("--cases");
const maxCases = casesArg > 0 ? Number(process.argv[casesArg + 1]) : Infinity;

const { games } = JSON.parse(readFileSync("data/processed/engine_fixture.json", "utf8")) as { games: Game[] };
const evalData = JSON.parse(readFileSync("data/processed/eval_fixture.json", "utf8")) as {
  edges: [number, number, number][];
  cases: { likes: number[]; held: number; exclude: number[] }[];
};
const cases = evalData.cases.slice(0, maxCases);
const index = buildCatalogIndex(games);

// Edges by game, so each case gets only the edges that touch its list (as the API does).
const byGame = new Map<number, CfEdge[]>();
for (const [gameId, neighborId, sim] of evalData.edges) {
  const e = { gameId, neighborId, sim };
  for (const id of [gameId, neighborId]) {
    if (!byGame.has(id)) byGame.set(id, []);
    byGame.get(id)!.push(e);
  }
}

const VARIANTS: VariantName[] = ["default", "content-only", "cf-only", "no-categories", "double-categories"];

function mostCommonCategory(likes: number[]): string | null {
  const counts = new Map<string, number>();
  for (const id of likes) for (const c of index.games.get(id)?.categories ?? []) counts.set(c, (counts.get(c) ?? 0) + 1);
  let best: string | null = null;
  let n = 0;
  for (const [c, k] of counts) if (k > n || (k === n && best !== null && c < best)) [best, n] = [c, k];
  return n >= 2 ? best : null; // only meaningful if at least 2 favorites share it
}

function jaccard(a: string[], b: string[]): number {
  const A = new Set(a);
  const inter = b.filter((x) => A.has(x)).length;
  const union = new Set([...a, ...b]).size;
  return union ? inter / union : 0;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : NaN;
};

const rows: Record<string, string | number>[] = [];
for (const variant of VARIANTS) {
  const W = weightsFor(variant);
  let hit10 = 0;
  let hit30 = 0;
  let genreCases = 0;
  let genreShare = 0;
  let diversity = 0;
  const pop: number[] = [];
  const t0 = performance.now();
  for (const c of cases) {
    const likes = c.likes.map((gameId, i) => ({ gameId, rank: i + 1 }));
    const edges = c.likes.flatMap((id) => byGame.get(id) ?? []);
    const out = recommend(index, edges, { likes, exclude: c.exclude }, W);
    const ids = out.results.map((r) => r.game.id);
    if (ids.slice(0, 10).includes(c.held)) hit10++;
    if (ids.includes(c.held)) hit30++;
    const top10 = out.results.slice(0, 10).map((r) => r.game);
    pop.push(...top10.map((g) => g.numRatings));
    const cat = mostCommonCategory(c.likes);
    if (cat) {
      genreCases++;
      genreShare += top10.filter((g) => g.categories.includes(cat)).length / Math.max(top10.length, 1);
    }
    const top5 = top10.slice(0, 5);
    let pairs = 0;
    let sum = 0;
    for (let i = 0; i < top5.length; i++)
      for (let j = i + 1; j < top5.length; j++) {
        sum += 1 - jaccard(top5[i]!.mechanics, top5[j]!.mechanics);
        pairs++;
      }
    diversity += pairs ? sum / pairs : 0;
  }
  const n = cases.length;
  rows.push({
    variant,
    "hit@10": +(hit10 / n).toFixed(3),
    "hit@30": +(hit30 / n).toFixed(3),
    "same-genre share of top 10": +(genreShare / Math.max(genreCases, 1)).toFixed(3),
    "top-5 diversity (1 - mech. Jaccard)": +(diversity / n).toFixed(3),
    "median ratings of top 10": median(pop),
    "ms per request": +((performance.now() - t0) / n).toFixed(1),
  });
  console.error(`${variant}: done`);
}

console.log(`Offline hold-out test: ${cases.length} users, one hidden favorite each, no survey, train-only CF.\n`);
console.table(rows);
const header = Object.keys(rows[0]!);
writeFileSync(
  "data/processed/eval_offline.csv",
  [header.join(","), ...rows.map((r) => header.map((h) => r[h]).join(","))].join("\n") + "\n",
);
console.log("\nwrote data/processed/eval_offline.csv");
