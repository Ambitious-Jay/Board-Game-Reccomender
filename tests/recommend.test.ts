import { describe, expect, it } from "vitest";
import {
  buildCatalogIndex,
  effectiveWeights,
  passesFilters,
  rankWeights,
  recommend,
  summarizeTraits,
  WEIGHTS,
  type CfEdge,
  type Game,
  type Weights,
} from "@/lib/recommend";

// Small synthetic catalog. Names are invented; no BGG data in the repo.
function mk(id: number, name: string, o: Partial<Game> = {}): Game {
  return {
    id,
    name,
    year: 2015,
    minPlayers: 2,
    maxPlayers: 4,
    minPlaytime: 45,
    maxPlaytime: 60,
    weight: 2.5,
    bayesRating: 7.0,
    numRatings: 5000,
    rank: id,
    mechanics: [],
    categories: [],
    domains: [],
    imageUrl: null,
    family: null,
    traitCoop: 0.2,
    traitLuck: 0.3,
    traitSocial: 0.25,
    ...o,
  };
}

const coopBase = { mechanics: ["Cooperative Game", "Hand Management", "Action Points"], categories: ["Medical"], domains: ["Strategy"], traitCoop: 0.9 };
const GAMES: Game[] = [
  mk(1, "Tile Town", { mechanics: ["Set Collection", "Tile Placement"], categories: ["Medieval"], domains: ["Family"], weight: 1.9 }),
  mk(2, "Tile Kingdom", { mechanics: ["Set Collection", "Tile Placement", "Trading"], categories: ["Medieval"], domains: ["Family"], weight: 2.0 }),
  mk(3, "Route Traders", { mechanics: ["Trading", "Dice Rolling", "Network and Route Building"], categories: ["Economic"], domains: ["Family", "Strategy"], weight: 2.3, traitLuck: 0.7, traitSocial: 0.7 }),
  mk(4, "Outbreak Squad", { ...coopBase, weight: 2.4 }),
  mk(5, "Spirit Guard", { mechanics: ["Cooperative Game", "Variable Player Powers", "Hand Management"], categories: ["Fantasy"], domains: ["Strategy"], weight: 4.0, traitCoop: 0.85 }),
  mk(6, "Dungeon Pact", { mechanics: ["Cooperative Game", "Hand Management", "Scenario / Mission / Campaign Game"], categories: ["Fantasy", "Adventure"], domains: ["Thematic"], weight: 3.8, traitCoop: 0.92 }),
  mk(7, "Outbreak Rescue", { ...coopBase, weight: 2.5 }),
  mk(8, "Outbreak Rescue Twin", { ...coopBase, weight: 2.5 }),
  mk(9, "Grain Barons", { mechanics: ["Worker Placement", "Hand Management"], categories: ["Economic", "Farming"], domains: ["Strategy"], weight: 3.9 }),
  mk(10, "Secret Council", { mechanics: ["Hidden Roles", "Voting"], categories: ["Political"], domains: ["Party"], weight: 1.5, minPlayers: 5, maxPlayers: 10, minPlaytime: 30, maxPlaytime: 30, traitSocial: 0.95 }),
  mk(11, "Word Spies", { mechanics: ["Team-Based Game", "Communication Limits"], categories: ["Word Game"], domains: ["Party"], weight: 1.3, maxPlayers: 8, minPlaytime: 15, maxPlaytime: 15, traitSocial: 0.85, traitCoop: 0.5 }),
  mk(12, "Endless War", { mechanics: ["Dice Rolling", "Area Majority / Influence"], categories: ["Fantasy"], domains: ["War"], weight: 4.2, maxPlaytime: 240, traitCoop: 0.1, traitLuck: 0.6 }),
  mk(13, "Quiet Garden", { mechanics: ["Tile Placement", "Pattern Building"], categories: ["Farming"], domains: ["Family", "Abstract"], weight: 1.8, traitLuck: 0.1 }),
  mk(14, "Medium Euro", { mechanics: ["Worker Placement", "Set Collection"], categories: ["Economic"], domains: ["Strategy"], weight: 2.7 }),
];
const INDEX = buildCatalogIndex(GAMES);
const ids = (r: ReturnType<typeof recommend>) => r.results.map((x) => x.game.id);
const COOP_FAN = [{ gameId: 4, rank: 1 }, { gameId: 5, rank: 2 }, { gameId: 6, rank: 3 }];
const TILE_FAN = [{ gameId: 1, rank: 1 }, { gameId: 2, rank: 2 }, { gameId: 3, rank: 3 }];

describe("rankWeights", () => {
  it("is 1/sqrt(rank), normalized, and re-numbers ranks in order", () => {
    const w = rankWeights([{ gameId: 9, rank: 5 }, { gameId: 8, rank: 2 }, { gameId: 7, rank: 9 }]);
    expect(w.map((x) => x.gameId)).toEqual([8, 9, 7]);
    expect(w.map((x) => x.rank)).toEqual([1, 2, 3]);
    expect(w.reduce((a, b) => a + b.w, 0)).toBeCloseTo(1);
    expect(w[0]!.w / w[1]!.w).toBeCloseTo(Math.sqrt(2));
  });
});

describe("filters", () => {
  const g = mk(99, "x", { minPlayers: 2, maxPlayers: 4, maxPlaytime: 60, weight: 2.7 });
  it("a single player count must be supported", () => {
    expect(passesFilters(g, { minPlayers: 4, maxPlayers: 4 })).toBe(true);
    expect(passesFilters(g, { minPlayers: 5, maxPlayers: 5 })).toBe(false);
    expect(passesFilters(g, { minPlayers: 1 })).toBe(false); // one end set = that count
    expect(passesFilters(g, { maxPlayers: 3 })).toBe(true);
  });
  it("a player range needs at least one supported count (ranges overlap)", () => {
    expect(passesFilters(g, { minPlayers: 2, maxPlayers: 4 })).toBe(true); // game is 2-4
    expect(passesFilters(g, { minPlayers: 3, maxPlayers: 5 })).toBe(true); // 3 and 4 work
    expect(passesFilters(g, { minPlayers: 1, maxPlayers: 3 })).toBe(true); // 2 and 3 work
    expect(passesFilters(g, { minPlayers: 4, maxPlayers: 8 })).toBe(true); // 4 works
    expect(passesFilters(g, { minPlayers: 5, maxPlayers: 8 })).toBe(false); // none work
    expect(passesFilters(g, { minPlayers: 1, maxPlayers: 1 })).toBe(false);
  });
  it("a playtime range uses the tolerance at both ends", () => {
    // g plays 60 min. Tolerance 0.25: passes if 0.75*min <= 60 <= 1.25*max.
    expect(passesFilters(g, { minPlaytime: 80 })).toBe(true); // 60 >= 60
    expect(passesFilters(g, { minPlaytime: 90 })).toBe(false); // 60 < 67.5
    expect(passesFilters(g, { minPlaytime: 30, maxPlaytime: 50 })).toBe(true);
    expect(passesFilters(g, { minPlaytime: 30, maxPlaytime: 45 })).toBe(false);
  });
  it("playtime and complexity allow the tolerance from weights.ts", () => {
    expect(passesFilters(g, { maxPlaytime: 50 })).toBe(true); // 60 <= 50 * 1.25
    expect(passesFilters(g, { maxPlaytime: 45 })).toBe(false); // 60 > 56.25
    expect(passesFilters(g, { maxComplexity: 2.5 })).toBe(true); // 2.7 <= 2.75
    expect(passesFilters(g, { maxComplexity: 2.4 })).toBe(false);
  });
  it("unknown complexity and playtime pass", () => {
    expect(passesFilters(mk(98, "y", { weight: null, maxPlaytime: null, minPlaytime: null }), { maxComplexity: 1, maxPlaytime: 10 })).toBe(true);
  });
  it("unknown max players means max = min; unknown both fails a player filter", () => {
    const twoP = mk(97, "Duo", { minPlayers: 2, maxPlayers: null });
    expect(passesFilters(twoP, { minPlayers: 2, maxPlayers: 2 })).toBe(true);
    expect(passesFilters(twoP, { minPlayers: 4, maxPlayers: 4 })).toBe(false);
    const unknown = mk(96, "?", { minPlayers: null, maxPlayers: null });
    expect(passesFilters(unknown, { minPlayers: 3, maxPlayers: 3 })).toBe(false);
    expect(passesFilters(unknown, {})).toBe(true);
  });
  it("are applied inside recommend()", () => {
    const r = recommend(INDEX, [], { likes: TILE_FAN, filters: { minPlayers: 5, maxPlayers: 7 } });
    expect(r.results.length).toBeGreaterThan(0);
    for (const x of r.results) {
      // overlap with 5..7: the game supports at least one of 5, 6, 7
      expect(x.game.minPlayers!).toBeLessThanOrEqual(7);
      expect(x.game.maxPlayers!).toBeGreaterThanOrEqual(5);
    }
  });
  it("return an empty result with a warning if nothing passes", () => {
    const r = recommend(INDEX, [], { likes: TILE_FAN, filters: { minPlayers: 50 } });
    expect(r.results).toEqual([]);
    expect(r.warnings).toContain("no games pass the filters");
  });
});

describe("recommend", () => {
  it("never returns liked or dismissed games", () => {
    const r = recommend(INDEX, [], { likes: COOP_FAN, dismissed: [7] });
    expect(ids(r)).not.toContain(4);
    expect(ids(r)).not.toContain(5);
    expect(ids(r)).not.toContain(6);
    expect(ids(r)).not.toContain(7);
  });

  it("puts content-similar games first (co-op fan gets co-op games)", () => {
    const r = recommend(INDEX, [], { likes: COOP_FAN });
    expect([7, 8]).toContain(ids(r)[0]);
  });

  it("is deterministic", () => {
    const input = { likes: COOP_FAN, survey: { coop: 5 as const, complexity: 3 as const } };
    expect(recommend(INDEX, [], input)).toEqual(recommend(INDEX, [], input));
  });

  it("sets survey weight to 0 and renormalizes when there is no usable survey", () => {
    const none = recommend(INDEX, [], { likes: TILE_FAN });
    expect(none.effectiveWeights.survey).toBe(0);
    const ew = none.effectiveWeights;
    expect(ew.content + ew.cf + ew.survey + ew.quality).toBeCloseTo(1);
    // All-neutral answers are not usable either.
    expect(recommend(INDEX, [], { likes: TILE_FAN, survey: { coop: 3, luckTolerance: 5 } }).effectiveWeights.survey).toBe(0);
    expect(effectiveWeights(true).survey).toBeGreaterThan(0);
  });

  it("survey coop preference moves co-op games up for the same list", () => {
    const likes = [{ gameId: 14, rank: 1 }, { gameId: 9, rank: 2 }, { gameId: 1, rank: 3 }];
    const pos = (coop: 1 | 5) => ids(recommend(INDEX, [], { likes, survey: { coop } })).indexOf(7);
    expect(pos(5)).toBeLessThan(pos(1));
  });

  it("'not interested' pushes down similar games, not only the dismissed one", () => {
    const before = recommend(INDEX, [], { likes: COOP_FAN });
    const after = recommend(INDEX, [], { likes: COOP_FAN, dismissed: [7] });
    const twin = (r: typeof before) => r.results.find((x) => x.game.id === 8)!;
    // The twin is identical in content and there are no CF edges, so the penalty is the full content sim.
    expect(twin(after).breakdown.dismissal).toBeCloseTo(1, 5);
    expect(twin(before).score - twin(after).score).toBeCloseTo(WEIGHTS.dismissalPenalty, 2);
    // An unrelated game gets a smaller penalty than the twin.
    const party = after.results.find((x) => x.game.id === 11)!;
    expect(party.breakdown.dismissal).toBeLessThan(twin(after).breakdown.dismissal);
  });

  it("MMR keeps near-duplicates apart", () => {
    const withLambda = (lambda: number): Weights => ({ ...WEIGHTS, mmr: { ...WEIGHTS.mmr, lambda } });
    const plain = recommend(INDEX, [], { likes: COOP_FAN }, withLambda(1));
    // lambda = 1 is pure score order.
    const scores = plain.results.map((x) => x.breakdown.preMmrScore);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(ids(plain).slice(0, 2).sort()).toEqual([7, 8]); // the twins are the top 2 by raw score
    // In this tiny catalog the 3rd game is far behind, so the default 0.7 keeps the twins together;
    // a stronger diversity setting separates them.
    const diverse = ids(recommend(INDEX, [], { likes: COOP_FAN }, withLambda(0.5)));
    expect(diverse.slice(0, 2).sort()).not.toEqual([7, 8]);
  });

  it("uses CF edges and explains them only when CF contributes", () => {
    const edges: CfEdge[] = [{ gameId: 1, neighborId: 12, sim: 0.4 }];
    const withCf = recommend(INDEX, edges, { likes: TILE_FAN });
    const war = withCf.results.find((x) => x.game.id === 12)!;
    expect(war.breakdown.cf).toBe(1);
    expect(war.explanation.cfSource?.name).toBe("Tile Town");
    expect(war.explanation.reasons.join(" ")).toContain("Players who rate Tile Town highly");

    const noCf = recommend(INDEX, [], { likes: TILE_FAN });
    for (const x of noCf.results) {
      expect(x.explanation.cfSource).toBeUndefined();
      expect(x.explanation.reasons.join(" ")).not.toContain("Players who");
    }
  });

  it("every result has a headline; shared-feature text names the right user games", () => {
    const r = recommend(INDEX, [], { likes: COOP_FAN, survey: { coop: 5 } });
    for (const x of r.results) expect(x.explanation.headline.length).toBeGreaterThan(0);
    const top = r.results.find((x) => x.game.id === 7)!;
    const coop = top.explanation.sharedFeatures.find((f) => f.label === "Cooperative Game")!;
    expect(coop.ranks).toEqual([1, 2, 3]);
    expect(top.explanation.headline).toMatch(/^Shares .*#1 Outbreak Squad/);
    expect(top.explanation.surveyMatches).toContain("cooperative play");
  });

  it("category weight 0 removes category influence (genre over-reliance test, PLAN.md 12)", () => {
    const noCat: Weights = { ...WEIGHTS, content: { ...WEIGHTS.content, categories: 0 } };
    const a = recommend(INDEX, [], { likes: COOP_FAN }).results.find((x) => x.game.id === 12)!;
    const b = recommend(INDEX, [], { likes: COOP_FAN }, noCat).results.find((x) => x.game.id === 12)!;
    expect(a.breakdown.rawContent).not.toBeCloseTo(b.breakdown.rawContent, 6);
  });

  it("a game with no mechanics gets 0 on mechanics, not a free pass", () => {
    const blank = mk(50, "No Labels", { mechanics: [], categories: ["Medieval"], domains: ["Family"], weight: 1.95 });
    const idx = buildCatalogIndex([...GAMES, blank]);
    const r = recommend(idx, [], { likes: TILE_FAN });
    const blankRow = r.results.find((x) => x.game.id === 50)!;
    // Mechanics must count as 0 (weight kept in the denominator), so content cannot exceed the
    // share of the other parts. If mechanics were skipped, this game would score near 1.
    const c = WEIGHTS.content;
    const ceiling = (c.categories + c.domains + c.numeric) / (c.mechanics + c.categories + c.domains + c.numeric);
    expect(blankRow.breakdown.rawContent).toBeLessThanOrEqual(ceiling + 1e-9);
  });

  it("'A and B with your #x' names only games that have both labels", () => {
    const r = recommend(INDEX, [], { likes: TILE_FAN });
    for (const x of r.results) {
      const m = x.explanation.headline.match(/^Shares (.+) and (.+) with your (.+)$/);
      if (!m || x.explanation.headline.includes(", and ")) continue;
      const [a, b] = x.explanation.sharedFeatures;
      const named = [...m[3]!.matchAll(/#(\d+)/g)].map((y) => Number(y[1]));
      for (const rank of named) {
        expect(a!.ranks).toContain(rank);
        expect(b!.ranks).toContain(rank);
      }
    }
  });

  it("names domains as a genre", () => {
    const likes = [{ gameId: 10, rank: 1 }, { gameId: 11, rank: 2 }, { gameId: 13, rank: 3 }];
    const text = recommend(INDEX, [], { likes }).results.flatMap((x) => x.explanation.reasons).join(" | ");
    expect(text).not.toMatch(/Shares Party\b/);
  });

  it("family penalty: a game in the same series as a liked game drops below an identical non-series game", () => {
    const games = GAMES.map((g) => (g.id === 4 || g.id === 7 ? { ...g, family: "Outbreak" } : g));
    const r = recommend(buildCatalogIndex(games), [], { likes: COOP_FAN }, { ...WEIGHTS, mmr: { ...WEIGHTS.mmr, lambda: 1 } });
    const sameSeries = r.results.find((x) => x.game.id === 7)!;
    const twin = r.results.find((x) => x.game.id === 8)!; // identical content, no family
    expect(sameSeries.breakdown.family).toBe(1);
    expect(twin.breakdown.family).toBe(0);
    expect(twin.score - sameSeries.score).toBeCloseTo(WEIGHTS.familyPenalty, 6);
    expect(ids(r).indexOf(8)).toBeLessThan(ids(r).indexOf(7));
  });

  it("family penalty needs a real shared family (null never matches null)", () => {
    const r = recommend(INDEX, [], { likes: COOP_FAN });
    for (const x of r.results) expect(x.breakdown.family).toBe(0);
  });

  it("does not mention a survey match that most candidates have ('competitive play')", () => {
    // In a catalog where most games are competitive (like the real one), a competitive preference
    // is not distinctive. (The full fixture has 5 co-op games out of 14, so use only the others.)
    const mostlyCompetitive = buildCatalogIndex(GAMES.filter((g) => g.traitCoop < 0.5));
    const comp = recommend(mostlyCompetitive, [], { likes: TILE_FAN, survey: { coop: 1 } });
    expect(comp.results.length).toBeGreaterThan(0);
    for (const x of comp.results) expect(x.explanation.surveyMatches).not.toContain("competitive play");
    // A cooperative preference is distinctive here, so co-op games still get the reason.
    const coop = recommend(INDEX, [], { likes: COOP_FAN, survey: { coop: 5 } });
    expect(coop.results.find((x) => x.game.id === 7)!.explanation.surveyMatches).toContain("cooperative play");
  });

  it("never recommends games below the rating threshold, but they can be liked", () => {
    const niche = mk(60, "Niche Tile Game", { mechanics: ["Set Collection", "Tile Placement"], categories: ["Medieval"], domains: ["Family"], numRatings: 40 });
    const nicheFan = mk(61, "Niche Favorite", { mechanics: ["Cooperative Game", "Hand Management"], numRatings: 35 });
    const idx = buildCatalogIndex([...GAMES, niche, nicheFan]);
    const r = recommend(idx, [], { likes: TILE_FAN });
    expect(ids(r)).not.toContain(60); // near-perfect content match, but too few ratings
    const r2 = recommend(idx, [], { likes: [...COOP_FAN, { gameId: 61, rank: 4 }] });
    expect(r2.warnings.join(" ")).not.toContain("not in catalog");
    expect(r2.results.length).toBeGreaterThan(0);
  });

  it("warns about unknown and too few games", () => {
    const r = recommend(INDEX, [], { likes: [{ gameId: 1, rank: 1 }, { gameId: 12345, rank: 2 }] });
    expect(r.warnings.some((w) => w.includes("not in catalog"))).toBe(true);
    expect(r.warnings).toHaveLength(1); // one known game is enough (MIN_LIKES = 1)
    const none = recommend(INDEX, [], { likes: [{ gameId: 12345, rank: 1 }] });
    expect(none.warnings.some((w) => w.includes("no liked games"))).toBe(true);
  });

  it("works with a single favorite", () => {
    const r = recommend(INDEX, [], { likes: [{ gameId: 4, rank: 1 }] });
    expect(r.results.length).toBeGreaterThan(0);
    expect([7, 8]).toContain(r.results[0]!.game.id); // the co-op twins of game 4
    expect(r.results[0]!.explanation.headline).toMatch(/#1 Outbreak Squad/);
  });
});

describe("summarizeTraits", () => {
  it("reports labels most favorites share, with positive smoothed lift", () => {
    const s = summarizeTraits(INDEX, COOP_FAN);
    const labels = s.shared.map((t) => t.label);
    expect(labels).toContain("Cooperative Game");
    expect(labels).toContain("Hand Management");
    expect(labels).not.toContain("Medical"); // only 1 of 3 games
    for (const t of s.shared) expect(t.lift).toBeGreaterThan(0);
    expect(s.averages.coop).toBeGreaterThan(0.8);
  });
});
