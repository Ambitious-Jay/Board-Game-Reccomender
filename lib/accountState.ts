/**
 * The user's working state (list, survey, filters, dismissals). The same shape is kept in
 * localStorage for guests and in the database for accounts. Shared by client and server.
 */
import type { GameSummary } from "@/lib/api";
import type { Filters, Likert, PlaytimePref } from "@/lib/recommend/types";

export const WHY_TAGS = ["Theme", "Strategy", "Luck", "Social", "Art", "Short playtime", "Easy to teach"] as const;
export const LIKES_MOST = ["Theme", "Strategy", "Social", "Quick to learn"] as const;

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

export interface AppState {
  version: 1;
  likes: LikedGame[]; // index 0 = rank 1
  survey: SurveyState;
  surveyDone: boolean;
  filters: Filters;
  filtersTouched: boolean; // once the user edits filters, stop pre-filling them from the survey
  dismissed: number[];
}

export const EMPTY_STATE: AppState = {
  version: 1,
  likes: [],
  survey: { likesMost: [] },
  surveyDone: false,
  filters: {},
  filtersTouched: false,
  dismissed: [],
};

/** What PUT /api/me/state accepts: games by id only (names come from our catalog). */
export interface SaveStateBody {
  likes: { gameId: number; whyTags: string[] }[];
  survey: SurveyState;
  surveyDone: boolean;
  filters: Filters;
  filtersTouched: boolean;
  dismissed: number[];
}

export function toSaveBody(s: AppState): SaveStateBody {
  return {
    likes: s.likes.map((g) => ({ gameId: g.id, whyTags: g.whyTags })),
    survey: s.survey,
    surveyDone: s.surveyDone,
    filters: s.filters,
    filtersTouched: s.filtersTouched,
    dismissed: s.dismissed,
  };
}

// ---- validation (server side; the body comes from the browser) ----

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const isLikert = (v: unknown): v is Likert => isInt(v, 1, 5);
const PLAYTIMES: PlaytimePref[] = ["short", "medium", "long", "epic"];

export function parseSaveBody(body: unknown): SaveStateBody | string {
  if (typeof body !== "object" || body === null) return "body must be an object";
  const b = body as Record<string, unknown>;

  if (!Array.isArray(b.likes) || b.likes.length > 10) return "likes must be an array of at most 10 games";
  const likes: SaveStateBody["likes"] = [];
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
    likes,
    survey,
    surveyDone: b.surveyDone === true,
    filters,
    filtersTouched: b.filtersTouched === true,
    dismissed: [...new Set(b.dismissed as number[])],
  };
}

/**
 * Merge a guest list into an account (PLAN.md section 7): keep the account's games first, then append
 * guest games that are new, up to 10. Survey and filters: the account's if it has answered, else the guest's.
 * Dismissals: union.
 */
export function mergeGuestIntoAccount(account: AppState, guest: AppState): AppState {
  const have = new Set(account.likes.map((g) => g.id));
  const likes = [...account.likes, ...guest.likes.filter((g) => !have.has(g.id))].slice(0, 10);
  const useGuestSurvey = !account.surveyDone && guest.surveyDone;
  return {
    ...account,
    likes,
    survey: useGuestSurvey ? guest.survey : account.survey,
    surveyDone: account.surveyDone || guest.surveyDone,
    filters: useGuestSurvey ? guest.filters : account.filters,
    filtersTouched: useGuestSurvey ? guest.filtersTouched : account.filtersTouched,
    dismissed: [...new Set([...account.dismissed, ...guest.dismissed])],
  };
}
