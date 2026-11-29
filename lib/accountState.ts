/**
 * The user's working state: 1-10 PROFILES, each with its own ranked list, survey, filters and
 * "not interested" list (e.g. "For me" and "Game night group"), plus which profile is open.
 * The same shape is kept in localStorage for guests and in the database for accounts.
 * Shared by client and server.
 */
import type { GameSummary } from "@/lib/api";
import type { Filters, Likert, PlaytimePref } from "@/lib/recommend/types";

export const WHY_TAGS = ["Theme", "Strategy", "Luck", "Social", "Art", "Short playtime", "Easy to teach"] as const;
export const LIKES_MOST = ["Theme", "Strategy", "Social", "Quick to learn"] as const;
export const MAX_PROFILES = 10;
export const MAX_PROFILE_NAME = 40;
export const DEFAULT_PROFILE_NAME = "My games";

export interface LikedGame extends GameSummary {
  whyTags: string[];
}

/** Raw survey answers as the user gave them (toEngineSurvey maps them to the engine's shape). */
export interface SurveyState {
  coop?: Likert;
  luckTolerance?: Likert;
  complexity?: Likert;
  rulebook?: Likert; // second complexity item (willingness to read a long rulebook)
  social?: Likert;
  playtime?: PlaytimePref;
  groupSize?: number;
  likesMost: string[];
}

export interface Profile {
  id: string; // uuid
  name: string;
  likes: LikedGame[]; // index 0 = rank 1
  survey: SurveyState;
  surveyDone: boolean;
  filters: Filters;
  filtersTouched: boolean; // once the user edits filters, stop pre-filling them from the survey
  dismissed: number[];
}

export interface AppState {
  version: 2;
  profiles: Profile[]; // 1..MAX_PROFILES, in display order
  activeId: string;
}

/** Fixed id used only for the very first render (server snapshot); replaced by a random id on load. */
export const PLACEHOLDER_ID = "00000000-0000-4000-8000-000000000000";

export function newProfile(name: string, id: string = randomId()): Profile {
  return { id, name, likes: [], survey: { likesMost: [] }, surveyDone: false, filters: {}, filtersTouched: false, dismissed: [] };
}

export function randomId(): string {
  return globalThis.crypto.randomUUID();
}

export const EMPTY_STATE: AppState = {
  version: 2,
  profiles: [newProfile(DEFAULT_PROFILE_NAME, PLACEHOLDER_ID)],
  activeId: PLACEHOLDER_ID,
};

export function activeProfile(s: AppState): Profile {
  return s.profiles.find((p) => p.id === s.activeId) ?? s.profiles[0]!;
}

/** A name that is not used yet: "Profile 2", "Profile 3", ... */
export function nextProfileName(s: AppState, base = "Profile"): string {
  const used = new Set(s.profiles.map((p) => p.name));
  for (let i = s.profiles.length + 1; ; i++) if (!used.has(`${base} ${i}`)) return `${base} ${i}`;
}

// ---- what PUT /api/me/state accepts: games by id only (names come from our catalog) ----

export interface SaveProfile {
  id: string;
  name: string;
  likes: { gameId: number; whyTags: string[] }[];
  survey: SurveyState;
  surveyDone: boolean;
  filters: Filters;
  filtersTouched: boolean;
  dismissed: number[];
}

export interface SaveStateBody {
  profiles: SaveProfile[];
  activeId: string;
}

export function toSaveBody(s: AppState): SaveStateBody {
  return {
    activeId: s.activeId,
    profiles: s.profiles.map((p) => ({
      id: p.id,
      name: p.name,
      likes: p.likes.map((g) => ({ gameId: g.id, whyTags: g.whyTags })),
      survey: p.survey,
      surveyDone: p.surveyDone,
      filters: p.filters,
      filtersTouched: p.filtersTouched,
      dismissed: p.dismissed,
    })),
  };
}

// ---- validation (server side; the body comes from the browser) ----

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const isLikert = (v: unknown): v is Likert => isInt(v, 1, 5);
const PLAYTIMES: PlaytimePref[] = ["short", "medium", "long", "epic"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseProfile(raw: unknown): SaveProfile | string {
  if (typeof raw !== "object" || raw === null) return "each profile must be an object";
  const b = raw as Record<string, unknown>;
  if (typeof b.id !== "string" || !UUID_RE.test(b.id) || b.id === PLACEHOLDER_ID) return "profile id must be a uuid";
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (name.length < 1 || name.length > MAX_PROFILE_NAME) return `profile name must be 1-${MAX_PROFILE_NAME} characters`;

  if (!Array.isArray(b.likes) || b.likes.length > 10) return "likes must be an array of at most 10 games";
  const likes: SaveProfile["likes"] = [];
  const seen = new Set<number>();
  for (const l of b.likes) {
    const x = l as Record<string, unknown>;
    if (!isInt(x?.gameId, 1, 10_000_000) || seen.has(x.gameId)) return "each like needs a unique integer gameId";
    if (!Array.isArray(x.whyTags) || !x.whyTags.every((t) => (WHY_TAGS as readonly string[]).includes(t as string))) {
      return "whyTags must come from the fixed list";
    }
    seen.add(x.gameId);
    likes.push({ gameId: x.gameId, whyTags: [...new Set(x.whyTags as string[])] });
  }

  const s = (b.survey ?? {}) as Record<string, unknown>;
  if (typeof s !== "object") return "survey must be an object";
  const survey: SurveyState = { likesMost: [] };
  for (const k of ["coop", "luckTolerance", "complexity", "rulebook", "social"] as const) {
    if (s[k] == null) continue;
    if (!isLikert(s[k])) return `survey.${k} must be 1-5`;
    survey[k] = s[k];
  }
  if (s.playtime != null) {
    if (!PLAYTIMES.includes(s.playtime as PlaytimePref)) return "survey.playtime is invalid";
    survey.playtime = s.playtime as PlaytimePref;
  }
  if (s.groupSize != null) {
    if (!isInt(s.groupSize, 1, 30)) return "survey.groupSize must be 1-30";
    survey.groupSize = s.groupSize;
  }
  if (s.likesMost != null) {
    if (!Array.isArray(s.likesMost) || !s.likesMost.every((t) => (LIKES_MOST as readonly string[]).includes(t as string))) {
      return "survey.likesMost must come from the fixed list";
    }
    survey.likesMost = [...new Set(s.likesMost as string[])];
  }

  const f = (b.filters ?? {}) as Record<string, unknown>;
  if (typeof f !== "object") return "filters must be an object";
  const filters: Filters = {};
  for (const k of ["minPlayers", "maxPlayers"] as const) {
    if (f[k] == null) continue;
    if (!isInt(f[k], 1, 30)) return `filters.${k} must be 1-30`;
    filters[k] = f[k];
  }
  for (const k of ["minPlaytime", "maxPlaytime"] as const) {
    if (f[k] == null) continue;
    if (!isInt(f[k], 5, 1000)) return `filters.${k} must be 5-1000`;
    filters[k] = f[k];
  }
  if (f.maxComplexity != null) {
    if (typeof f.maxComplexity !== "number" || f.maxComplexity < 1 || f.maxComplexity > 5) return "filters.maxComplexity must be 1-5";
    filters.maxComplexity = f.maxComplexity;
  }

  if (!Array.isArray(b.dismissed) || b.dismissed.length > 500 || !b.dismissed.every((d) => isInt(d, 1, 10_000_000))) {
    return "dismissed must be an array of up to 500 integer ids";
  }

  return {
    id: b.id.toLowerCase(),
    name,
    likes,
    survey,
    surveyDone: b.surveyDone === true,
    filters,
    filtersTouched: b.filtersTouched === true,
    dismissed: [...new Set(b.dismissed as number[])],
  };
}

export function parseSaveBody(body: unknown): SaveStateBody | string {
  if (typeof body !== "object" || body === null) return "body must be an object";
  const b = body as Record<string, unknown>;
  if (!Array.isArray(b.profiles) || b.profiles.length < 1 || b.profiles.length > MAX_PROFILES) {
    return `profiles must be an array of 1-${MAX_PROFILES}`;
  }
  const profiles: SaveProfile[] = [];
  for (const raw of b.profiles) {
    const p = parseProfile(raw);
    if (typeof p === "string") return p;
    if (profiles.some((q) => q.id === p.id)) return "profile ids must be unique";
    profiles.push(p);
  }
  const activeId = typeof b.activeId === "string" ? b.activeId.toLowerCase() : "";
  if (!profiles.some((p) => p.id === activeId)) return "activeId must be one of the profiles";
  return { profiles, activeId };
}

/**
 * Merge a guest's profiles into an account (PLAN.md section 7, extended for profiles): every guest
 * profile that has games is ADDED as a new profile (new id, name marked as from this browser), up to
 * MAX_PROFILES. Nothing in the account's existing profiles changes, so lists never get mixed.
 * Exception: a brand-new account (one profile, no games, no survey) is REPLACED by the guest profiles,
 * with their names unchanged, and the first one is opened.
 */
export function mergeGuestIntoAccount(account: AppState, guest: AppState): AppState {
  const filled = guest.profiles.filter((g) => g.likes.length > 0);
  const only = account.profiles[0]!;
  if (account.profiles.length === 1 && only.likes.length === 0 && !only.surveyDone && filled.length > 0) {
    const profiles = filled.slice(0, MAX_PROFILES).map((g) => ({ ...g, id: randomId() }));
    return { ...account, profiles, activeId: profiles[0]!.id };
  }
  const used = new Set(account.profiles.map((p) => p.name));
  const added: Profile[] = [];
  for (const g of guest.profiles) {
    if (g.likes.length === 0) continue;
    if (account.profiles.length + added.length >= MAX_PROFILES) break;
    let name = g.name.length <= MAX_PROFILE_NAME - 10 ? `${g.name} (guest)` : `${g.name.slice(0, MAX_PROFILE_NAME - 10)} (guest)`;
    for (let i = 2; used.has(name); i++) name = `${g.name.slice(0, MAX_PROFILE_NAME - 14)} (guest ${i})`;
    used.add(name);
    added.push({ ...g, id: randomId(), name });
  }
  return { ...account, profiles: [...account.profiles, ...added] };
}

/** Guest data saved before profiles existed (v1: one list) becomes one profile. */
export function migrateV1(v1: Omit<Profile, "id" | "name"> & { version: 1 }): AppState {
  const p: Profile = {
    ...newProfile(DEFAULT_PROFILE_NAME),
    likes: v1.likes ?? [],
    survey: { ...(v1.survey ?? {}), likesMost: v1.survey?.likesMost ?? [] },
    surveyDone: v1.surveyDone ?? false,
    filters: v1.filters ?? {},
    filtersTouched: v1.filtersTouched ?? false,
    dismissed: v1.dismissed ?? [],
  };
  return { version: 2, profiles: [p], activeId: p.id };
}
