/** Request/response shapes shared by the API routes and the client, plus request validation. */
import type { Explanation, Filters, RankedGame, ScoreBreakdown, ComponentWeights, SurveyAnswers } from "@/lib/recommend/types";

export interface GameSummary {
  id: number;
  name: string;
  year: number | null;
  minPlayers: number | null;
  maxPlayers: number | null;
}

export interface SearchResponse {
  games: GameSummary[];
}

export interface RecommendRequest {
  likes: RankedGame[];
  survey?: SurveyAnswers;
  filters?: Filters;
  dismissed?: number[];
  debug?: boolean;
}

export interface ResultGame extends GameSummary {
  minPlaytime: number | null;
  maxPlaytime: number | null;
  weight: number | null;
  imageUrl: string | null;
  rank: number;
}

export interface RecommendResult {
  game: ResultGame;
  explanation: Explanation;
  breakdown?: ScoreBreakdown; // only when debug
  score?: number; // only when debug
}

export interface RecommendResponse {
  results: RecommendResult[];
  sharedTraits: string[];
  candidatesAfterFilters: number;
  warnings: string[];
  effectiveWeights?: ComponentWeights; // only when debug
  timingMs?: { catalog: number; edges: number; engine: number }; // only when debug
}

// ---- validation (no dependency; the inputs are small) ----

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const isNum = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const LIKERT_KEYS = ["coop", "luckTolerance", "complexity", "social", "aesthetic"] as const;
const PLAYTIMES = ["short", "medium", "long", "epic"];

export function parseRecommendRequest(body: unknown): RecommendRequest | string {
  if (typeof body !== "object" || body === null) return "body must be a JSON object";
  const b = body as Record<string, unknown>;

  if (!Array.isArray(b.likes) || b.likes.length < 1 || b.likes.length > 10) return "likes must have 1 to 10 games";
  const likes: RankedGame[] = [];
  for (const l of b.likes) {
    const x = l as Record<string, unknown>;
    if (!isInt(x?.gameId, 1, 10_000_000) || !isInt(x?.rank, 1, 100)) return "each like needs integer gameId and rank";
    likes.push({ gameId: x.gameId, rank: x.rank });
  }

  let survey: SurveyAnswers | undefined;
  if (b.survey !== undefined && b.survey !== null) {
    if (typeof b.survey !== "object") return "survey must be an object";
    const s = b.survey as Record<string, unknown>;
    survey = {};
    for (const k of LIKERT_KEYS) {
      if (s[k] === undefined || s[k] === null) continue;
      if (!isInt(s[k], 1, 5)) return `survey.${k} must be 1-5`;
      survey[k] = s[k] as 1 | 2 | 3 | 4 | 5;
    }
    if (s.playtime !== undefined && s.playtime !== null) {
      if (!PLAYTIMES.includes(s.playtime as string)) return "survey.playtime is invalid";
      survey.playtime = s.playtime as SurveyAnswers["playtime"];
    }
  }

  let filters: Filters | undefined;
  if (b.filters !== undefined && b.filters !== null) {
    if (typeof b.filters !== "object") return "filters must be an object";
    const f = b.filters as Record<string, unknown>;
    filters = {};
    if (f.playerCount != null) {
      if (!isInt(f.playerCount, 1, 30)) return "filters.playerCount must be 1-30";
      filters.playerCount = f.playerCount;
    }
    if (f.maxPlaytime != null) {
      if (!isInt(f.maxPlaytime, 5, 1000)) return "filters.maxPlaytime must be 5-1000 minutes";
      filters.maxPlaytime = f.maxPlaytime;
    }
    if (f.maxComplexity != null) {
      if (!isNum(f.maxComplexity, 1, 5)) return "filters.maxComplexity must be 1-5";
      filters.maxComplexity = f.maxComplexity;
    }
  }

  let dismissed: number[] | undefined;
  if (b.dismissed !== undefined && b.dismissed !== null) {
    if (!Array.isArray(b.dismissed) || b.dismissed.length > 500) return "dismissed must be an array of up to 500 ids";
    if (!b.dismissed.every((d) => isInt(d, 1, 10_000_000))) return "dismissed ids must be integers";
    dismissed = b.dismissed as number[];
  }

  return { likes, survey, filters, dismissed, debug: b.debug === true };
}
