import { describe, expect, it } from "vitest";
import { EMPTY_STATE, mergeGuestIntoAccount, parseSaveBody, toSaveBody, type AppState } from "@/lib/accountState";

const game = (id: number, name = `G${id}`) => ({ id, name, year: 2000, minPlayers: 2, maxPlayers: 4, whyTags: [] as string[] });
const state = (p: Partial<AppState>): AppState => ({ ...EMPTY_STATE, ...p });

describe("parseSaveBody", () => {
  const valid = toSaveBody(
    state({
      likes: [{ ...game(13), whyTags: ["Strategy"] }, game(822)],
      survey: { coop: 2, complexity: 3, rulebook: 4, playtime: "medium", groupSize: 4, likesMost: ["Theme"] },
      surveyDone: true,
      filters: { minPlayers: 2, maxPlayers: 4, maxPlaytime: 60 },
      dismissed: [9209],
    }),
  );

  it("accepts a valid body and keeps every field", () => {
    const r = parseSaveBody(valid);
    expect(typeof r).toBe("object");
    expect(r).toEqual(valid);
  });

  it("rejects bad input with a message", () => {
    const bad = (patch: object) => parseSaveBody({ ...valid, ...patch });
    expect(bad({ likes: Array.from({ length: 11 }, (_, i) => ({ gameId: i + 1, whyTags: [] })) })).toMatch(/at most 10/);
    expect(bad({ likes: [{ gameId: 1, whyTags: [] }, { gameId: 1, whyTags: [] }] })).toMatch(/unique/);
    expect(bad({ likes: [{ gameId: 1, whyTags: ["<script>"] }] })).toMatch(/fixed list/);
    expect(bad({ survey: { coop: 7, likesMost: [] } })).toMatch(/coop/);
    expect(bad({ survey: { playtime: "forever", likesMost: [] } })).toMatch(/playtime/);
    expect(bad({ survey: { likesMost: ["Art"] } })).toMatch(/fixed list/); // Art was removed from the survey
    expect(bad({ filters: { minPlayers: 0 } })).toMatch(/minPlayers/);
    expect(bad({ dismissed: ["x"] })).toMatch(/dismissed/);
    expect(parseSaveBody(null)).toMatch(/object/);
  });

  it("drops unknown survey keys (e.g. an old 'aesthetic' answer) instead of storing them", () => {
    const r = parseSaveBody({ ...valid, survey: { ...valid.survey, aesthetic: 5, evil: "x" } });
    expect(r).not.toBeTypeOf("string");
    expect(Object.keys((r as { survey: object }).survey)).not.toContain("aesthetic");
    expect(Object.keys((r as { survey: object }).survey)).not.toContain("evil");
  });

  it("removes duplicate dismissals and why tags", () => {
    const r = parseSaveBody({ ...valid, dismissed: [5, 5, 6], likes: [{ gameId: 1, whyTags: ["Luck", "Luck"] }] });
    expect(r).toMatchObject({ dismissed: [5, 6], likes: [{ gameId: 1, whyTags: ["Luck"] }] });
  });
});

describe("mergeGuestIntoAccount", () => {
  it("keeps account games first, appends new guest games, caps at 10", () => {
    const account = state({ likes: [game(1), game(2)] });
    const guest = state({ likes: [game(2), game(3), ...Array.from({ length: 9 }, (_, i) => game(100 + i))] });
    const m = mergeGuestIntoAccount(account, guest);
    expect(m.likes.map((g) => g.id).slice(0, 3)).toEqual([1, 2, 3]);
    expect(m.likes).toHaveLength(10);
  });

  it("uses the guest survey only if the account has none; dismissals are a union", () => {
    const guestSurvey = { coop: 5 as const, likesMost: [] };
    const guest = state({ survey: guestSurvey, surveyDone: true, filters: { maxPlaytime: 30 }, dismissed: [7, 8] });
    const fresh = mergeGuestIntoAccount(state({ dismissed: [8, 9] }), guest);
    expect(fresh.survey).toEqual(guestSurvey);
    expect(fresh.filters).toEqual({ maxPlaytime: 30 });
    expect(fresh.dismissed.sort()).toEqual([7, 8, 9]);

    const answered = mergeGuestIntoAccount(state({ survey: { coop: 1, likesMost: [] }, surveyDone: true }), guest);
    expect(answered.survey.coop).toBe(1);
  });
});
