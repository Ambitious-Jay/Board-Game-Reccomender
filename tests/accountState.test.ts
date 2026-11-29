import { describe, expect, it } from "vitest";
import {
  activeProfile,
  MAX_PROFILES,
  mergeGuestIntoAccount,
  migrateV1,
  newProfile,
  nextProfileName,
  parseSaveBody,
  PLACEHOLDER_ID,
  toSaveBody,
  type AppState,
  type Profile,
} from "@/lib/accountState";

const game = (id: number, name = `G${id}`) => ({ id, name, year: 2000, minPlayers: 2, maxPlayers: 4, whyTags: [] as string[] });
const profile = (name: string, p: Partial<Profile> = {}): Profile => ({ ...newProfile(name), ...p });
const state = (...profiles: Profile[]): AppState => ({ version: 2, profiles, activeId: profiles[0]!.id });

describe("parseSaveBody (profiles)", () => {
  const me = profile("For me", {
    likes: [{ ...game(13), whyTags: ["Strategy"] }, game(822)],
    survey: { coop: 2, complexity: 3, rulebook: 4, playtime: "medium", groupSize: 4, likesMost: ["Theme"] },
    surveyDone: true,
    filters: { minPlayers: 2, maxPlayers: 4, maxPlaytime: 60 },
    dismissed: [9209],
  });
  const group = profile("Game night", { likes: [game(178900)], dismissed: [13] });
  const valid = toSaveBody({ version: 2, profiles: [me, group], activeId: group.id });

  it("accepts a valid body and keeps every field of every profile", () => {
    expect(parseSaveBody(valid)).toEqual(valid);
  });

  it("rejects bad profile lists", () => {
    const bad = (patch: object) => parseSaveBody({ ...valid, ...patch });
    expect(bad({ profiles: [] })).toMatch(/1-10/);
    const eleven = Array.from({ length: MAX_PROFILES + 1 }, (_, i) => ({ ...valid.profiles[0], id: newProfile("x").id, name: `P${i}` }));
    expect(bad({ profiles: eleven })).toMatch(/1-10/);
    expect(bad({ profiles: [valid.profiles[0], valid.profiles[0]] })).toMatch(/unique/);
    expect(bad({ activeId: newProfile("x").id })).toMatch(/activeId/);
    expect(bad({ profiles: [{ ...valid.profiles[0], id: "not-a-uuid" }], activeId: "not-a-uuid" })).toMatch(/uuid/);
    expect(bad({ profiles: [{ ...valid.profiles[0], id: PLACEHOLDER_ID }], activeId: PLACEHOLDER_ID })).toMatch(/uuid/);
    expect(bad({ profiles: [{ ...valid.profiles[0], name: "  " }] })).toMatch(/name/);
    expect(bad({ profiles: [{ ...valid.profiles[0], name: "x".repeat(41) }] })).toMatch(/name/);
  });

  it("rejects bad content inside a profile", () => {
    const withP = (patch: object) => parseSaveBody({ ...valid, profiles: [{ ...valid.profiles[0], ...patch }, valid.profiles[1]] });
    expect(withP({ likes: Array.from({ length: 11 }, (_, i) => ({ gameId: i + 1, whyTags: [] })) })).toMatch(/at most 10/);
    expect(withP({ likes: [{ gameId: 1, whyTags: ["<script>"] }] })).toMatch(/fixed list/);
    expect(withP({ survey: { coop: 7, likesMost: [] } })).toMatch(/coop/);
    expect(withP({ survey: { likesMost: ["Art"] } })).toMatch(/fixed list/);
    expect(withP({ filters: { minPlayers: 0 } })).toMatch(/minPlayers/);
    expect(withP({ dismissed: ["x"] })).toMatch(/dismissed/);
  });

  it("trims names and drops unknown survey keys", () => {
    const p0in = { ...valid.profiles[0]!, name: "  For me  ", survey: { ...valid.profiles[0]!.survey, aesthetic: 5 } };
    const r = parseSaveBody({ ...valid, profiles: [p0in, valid.profiles[1]] });
    expect(r).not.toBeTypeOf("string");
    const p0 = (r as unknown as { profiles: { name: string; survey: object }[] }).profiles[0]!;
    expect(p0.name).toBe("For me");
    expect(Object.keys(p0.survey)).not.toContain("aesthetic");
  });
});

describe("profiles helpers", () => {
  it("activeProfile falls back to the first profile", () => {
    const a = profile("A");
    expect(activeProfile({ version: 2, profiles: [a], activeId: "missing" }).id).toBe(a.id);
  });
  it("nextProfileName skips used names", () => {
    expect(nextProfileName(state(profile("My games"), profile("Profile 3")))).toBe("Profile 4");
  });
  it("migrateV1 turns an old single list into one profile", () => {
    const s = migrateV1({
      version: 1,
      likes: [game(1)],
      survey: { coop: 5, likesMost: [] },
      surveyDone: true,
      filters: { maxPlaytime: 30 },
      filtersTouched: true,
      dismissed: [7],
    });
    expect(s.profiles).toHaveLength(1);
    expect(s.activeId).toBe(s.profiles[0]!.id);
    expect(s.profiles[0]).toMatchObject({ name: "My games", surveyDone: true, filters: { maxPlaytime: 30 }, dismissed: [7] });
  });
});

describe("mergeGuestIntoAccount (profiles)", () => {
  it("adds each non-empty guest profile as a new profile and changes nothing else", () => {
    const mine = profile("My games", { likes: [game(1)] });
    const account = state(mine);
    const guest = state(profile("My games", { likes: [game(2)] }), profile("Empty"), profile("Party", { likes: [game(3)] }));
    const m = mergeGuestIntoAccount(account, guest);
    expect(m.profiles.map((p) => p.name)).toEqual(["My games", "My games (guest)", "Party (guest)"]);
    expect(m.profiles[0]).toEqual(mine);
    expect(m.activeId).toBe(mine.id);
    expect(new Set(m.profiles.map((p) => p.id)).size).toBe(3);
    expect(m.profiles[1]!.id).not.toBe(guest.profiles[0]!.id); // new ids, no clash with the guest's ids
  });
  it("a brand-new empty account is replaced by the guest profiles (names kept, first one opened)", () => {
    const account = state(profile("My games"));
    const guest = state(profile("My games", { likes: [game(2)], surveyDone: true }), profile("Party", { likes: [game(3)] }));
    const m = mergeGuestIntoAccount(account, guest);
    expect(m.profiles.map((p) => p.name)).toEqual(["My games", "Party"]);
    expect(m.activeId).toBe(m.profiles[0]!.id);
    expect(m.profiles[0]!.likes.map((g) => g.id)).toEqual([2]);
    expect(m.profiles[0]!.surveyDone).toBe(true);
  });
  it("stops at the profile limit", () => {
    const account = state(...Array.from({ length: MAX_PROFILES - 1 }, (_, i) => profile(`P${i}`)));
    const guest = state(profile("A", { likes: [game(1)] }), profile("B", { likes: [game(2)] }));
    expect(mergeGuestIntoAccount(account, guest).profiles).toHaveLength(MAX_PROFILES);
  });
});
