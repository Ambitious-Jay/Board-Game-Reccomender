/**
 * Run the engine on hand-made profiles against the real catalog (offline, no DB).
 * Needs data/processed/engine_fixture.json from pipeline/export_fixture.py.
 *   npm run demo:recommend            # all profiles
 *   npm run demo:recommend -- --debug # also print score components
 */
import { readFileSync } from "node:fs";
import { buildCatalogIndex, recommend, summarizeTraits, type CfEdge, type Game, type RecommendInput } from "../lib/recommend";

const fixture = JSON.parse(readFileSync("data/processed/engine_fixture.json", "utf8")) as {
  games: Game[];
  edges: [number, number, number][];
};
const debug = process.argv.includes("--debug");

const t0 = performance.now();
const index = buildCatalogIndex(fixture.games);
const tIndex = performance.now() - t0;
const allEdges: CfEdge[] = fixture.edges.map(([gameId, neighborId, sim]) => ({ gameId, neighborId, sim }));

/** What the API route will do: fetch only edges that touch the user's liked or dismissed games. */
function edgesFor(input: RecommendInput): CfEdge[] {
  const ids = new Set([...input.likes.map((l) => l.gameId), ...(input.dismissed ?? [])]);
  return allEdges.filter((e) => ids.has(e.gameId) || ids.has(e.neighborId));
}

const PROFILES: { title: string; input: RecommendInput }[] = [
  {
    title: "Gateway / family-euro fan",
    input: {
      likes: [13, 822, 9209, 148228].map((gameId, i) => ({ gameId, rank: i + 1 })), // Catan, Carcassonne, Ticket to Ride, Splendor
      survey: { coop: 2, luckTolerance: 3, complexity: 2, social: 3, playtime: "medium" },
      filters: { minPlayers: 4, maxPlayers: 4 },
    },
  },
  {
    title: "Co-op fan",
    input: {
      likes: [30549, 162886, 174430].map((gameId, i) => ({ gameId, rank: i + 1 })), // Pandemic, Spirit Island, Gloomhaven
      survey: { coop: 5, luckTolerance: 3, complexity: 4, social: 2, playtime: "long" },
    },
  },
  {
    title: "Party-game fan",
    input: {
      likes: [178900, 128882, 39856, 262543].map((gameId, i) => ({ gameId, rank: i + 1 })), // Codenames, Avalon, Dixit, Wavelength
      survey: { coop: 3, luckTolerance: 4, complexity: 1, social: 5, playtime: "short" },
      filters: { minPlayers: 6, maxPlayers: 6, maxPlaytime: 45 },
    },
  },
];

const fmtRange = (a: number | null, b: number | null, unit = "") =>
  a === null && b === null ? "?" : a === b || b === null ? `${a}${unit}` : `${a ?? "?"}-${b}${unit}`;

console.log(`catalog index: ${index.size} games in ${tIndex.toFixed(0)} ms\n`);
for (const { title, input } of PROFILES) {
  const names = input.likes.map((l) => `#${l.rank} ${index.games.get(l.gameId)!.name}`).join(", ");
  const t = performance.now();
  const out = recommend(index, edgesFor(input), input);
  const ms = performance.now() - t;
  const traits = summarizeTraits(index, input.likes);

  console.log("=".repeat(100));
  console.log(`${title}: ${names}`);
  console.log(`survey: ${JSON.stringify(input.survey)}  filters: ${JSON.stringify(input.filters ?? {})}`);
  console.log(`traits your favorites share: ${traits.shared.map((s) => s.label).join(", ") || "(none)"}`);
  console.log(`candidates after filters: ${out.candidatesAfterFilters}, time: ${ms.toFixed(0)} ms, weights: ${JSON.stringify(out.effectiveWeights, (_, v) => (typeof v === "number" ? +v.toFixed(3) : v))}`);
  if (out.warnings.length) console.log(`warnings: ${out.warnings.join("; ")}`);
  console.log("");
  out.results.slice(0, 10).forEach((r, i) => {
    const g = r.game;
    console.log(
      `${String(i + 1).padStart(2)}. ${g.name} (${g.year}) — ${fmtRange(g.minPlayers, g.maxPlayers)}p, ` +
        `${fmtRange(g.minPlaytime, g.maxPlaytime, "m")}, weight ${g.weight?.toFixed(1) ?? "?"}, BGG #${g.rank}`,
    );
    console.log(`    ${r.explanation.headline}`);
    for (const reason of r.explanation.reasons.slice(1)) console.log(`    + ${reason}`);
    if (debug) {
      const b = r.breakdown;
      console.log(
        `    [score ${r.score.toFixed(3)} | content ${b.content.toFixed(2)} cf ${b.cf.toFixed(2)} survey ${b.survey.toFixed(2)} ` +
          `quality ${b.quality.toFixed(2)} pop -${b.popularity.toFixed(2)} dismiss -${b.dismissal.toFixed(2)}]`,
      );
    }
  });
  console.log("");
}
