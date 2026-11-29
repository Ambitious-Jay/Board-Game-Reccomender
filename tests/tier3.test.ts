import { describe, expect, it } from "vitest";
import { parseFeedback } from "@/lib/feedback";
import { buildCatalogIndex, recommend, VARIANT_NAMES, WEIGHTS, weightsFor, type Game } from "@/lib/recommend";

describe("weight variants", () => {
  it("default equals WEIGHTS; variants change only what they name", () => {
    expect(weightsFor("default")).toEqual(WEIGHTS);
    expect(weightsFor("no-categories").content.categories).toBe(0);
    expect(weightsFor("no-categories").content.mechanics).toBe(WEIGHTS.content.mechanics);
    expect(weightsFor("double-categories").content.categories).toBe(WEIGHTS.content.categories * 2);
    expect(weightsFor("content-only").components.cf).toBe(0);
    expect(weightsFor("cf-only").components.content).toBe(0);
    expect(WEIGHTS.content.categories).toBe(0.5); // VARIANTS must not mutate the base object
  });
});

describe("exclude", () => {
  const mk = (id: number, mechanics: string[]): Game => ({
    id, name: `G${id}`, year: 2015, minPlayers: 2, maxPlayers: 4, minPlaytime: 30, maxPlaytime: 60, weight: 2.5,
    bayesRating: 7, numRatings: 5000, rank: id, mechanics, categories: [], domains: [], imageUrl: null, family: null,
    traitCoop: 0.2, traitLuck: 0.3, traitSocial: 0.25,
  });
  const idx = buildCatalogIndex([mk(1, ["A"]), mk(2, ["A"]), mk(3, ["A", "B"]), mk(4, ["A", "B"]), mk(5, ["C"])]);
  it("hides a game without penalizing similar games (unlike dismissed)", () => {
    const likes = [{ gameId: 1, rank: 1 }, { gameId: 2, rank: 2 }];
    const ex = recommend(idx, [], { likes, exclude: [3] });
    expect(ex.results.map((r) => r.game.id)).not.toContain(3);
    expect(ex.results.find((r) => r.game.id === 4)!.breakdown.dismissal).toBe(0);
    const dis = recommend(idx, [], { likes, dismissed: [3] });
    expect(dis.results.find((r) => r.game.id === 4)!.breakdown.dismissal).toBeGreaterThan(0.5);
  });
});

describe("parseFeedback", () => {
  const ok = {
    sessionId: "3f2b8c1e-4a5d-4e6f-8a9b-0c1d2e3f4a5b",
    variant: "default",
    likes: [13, 822, 9209],
    survey: { coop: 2 },
    filters: { minPlayers: 4 },
    shown: [14996, 54043, 34635],
    gameId: 54043,
    response: "would_play",
  };
  it("accepts a valid answer and a removal (null)", () => {
    expect(parseFeedback(ok)).toMatchObject({ gameId: 54043, response: "would_play" });
    expect(parseFeedback({ ...ok, response: null })).toMatchObject({ response: null });
  });
  it("rejects bad input", () => {
    expect(parseFeedback({ ...ok, sessionId: "abc" })).toMatch(/uuid/);
    expect(parseFeedback({ ...ok, variant: "evil" })).toMatch(/variant/);
    expect(parseFeedback({ ...ok, gameId: 999 })).toMatch(/shown/);
    expect(parseFeedback({ ...ok, response: "meh" })).toMatch(/response/);
    expect(parseFeedback({ ...ok, survey: { x: "y".repeat(2000) } })).toMatch(/too large/);
    expect(parseFeedback({ ...ok, shown: Array.from({ length: 31 }, (_, i) => i + 1) })).toMatch(/shown/);
  });
  it("knows every variant name", () => {
    for (const v of VARIANT_NAMES) expect(parseFeedback({ ...ok, variant: v })).not.toBeTypeOf("string");
  });
});
