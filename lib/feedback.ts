/** Anonymous feedback on recommendations (PLAN.md section 12). Shared by client and server. */
import type { Filters, SurveyAnswers } from "@/lib/recommend/types";
import { VARIANT_NAMES, type VariantName } from "@/lib/recommend/weights";

export const RESPONSES = ["would_play", "not_for_me", "know_and_love", "know_and_dislike"] as const;
export type FeedbackResponse = (typeof RESPONSES)[number];

export const RESPONSE_LABELS: Record<FeedbackResponse, string> = {
  would_play: "Would play",
  not_for_me: "Not for me",
  know_and_love: "Know it, love it",
  know_and_dislike: "Know it, don't like it",
};

export interface FeedbackBody {
  sessionId: string; // random uuid for one results list; not linked to any account
  variant: VariantName;
  likes: number[];
  survey: SurveyAnswers;
  filters: Filters;
  shown: number[];
  gameId: number;
  response: FeedbackResponse | null; // null removes the answer
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0 && v < 10_000_000;

/** Validates shape and sizes. survey/filters are stored as given JSON, so their size is capped. */
export function parseFeedback(body: unknown): FeedbackBody | string {
  if (typeof body !== "object" || body === null) return "body must be an object";
  const b = body as Record<string, unknown>;
  if (typeof b.sessionId !== "string" || !UUID_RE.test(b.sessionId)) return "sessionId must be a uuid";
  if (!VARIANT_NAMES.includes(b.variant as VariantName)) return "unknown variant";
  if (!Array.isArray(b.likes) || b.likes.length < 1 || b.likes.length > 10 || !b.likes.every(isId)) return "likes must be 1-10 ids";
  if (!Array.isArray(b.shown) || b.shown.length < 1 || b.shown.length > 30 || !b.shown.every(isId)) return "shown must be 1-30 ids";
  if (!isId(b.gameId) || !b.shown.includes(b.gameId)) return "gameId must be one of the shown games";
  if (b.response !== null && !RESPONSES.includes(b.response as FeedbackResponse)) return "invalid response";
  for (const k of ["survey", "filters"] as const) {
    if (typeof b[k] !== "object" || b[k] === null || Array.isArray(b[k])) return `${k} must be an object`;
    if (JSON.stringify(b[k]).length > 1000) return `${k} is too large`;
  }
  return {
    sessionId: b.sessionId.toLowerCase(),
    variant: b.variant as VariantName,
    likes: b.likes as number[],
    survey: b.survey as SurveyAnswers,
    filters: b.filters as Filters,
    shown: b.shown as number[],
    gameId: b.gameId,
    response: b.response as FeedbackResponse | null,
  };
}
