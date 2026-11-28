"use client";
/**
 * Guest state, kept only in this browser's localStorage (PLAN.md section 7, "Guest behavior").
 * Every read/write is wrapped: private windows or blocked storage fall back to in-memory state.
 */
import { useCallback, useEffect, useState } from "react";
import type { GameSummary } from "@/lib/api";
import type { Filters, Likert, PlaytimePref, SurveyAnswers } from "@/lib/recommend/types";

export const WHY_TAGS = ["Theme", "Strategy", "Luck", "Social", "Art", "Short playtime", "Easy to teach"] as const;
export const LIKES_MOST = ["Theme", "Strategy", "Social", "Art", "Quick to learn"] as const;

export interface LikedGame extends GameSummary {
  whyTags: string[];
}

/** Raw survey answers as the user gave them. toEngineSurvey() maps them to the engine's shape. */
export interface SurveyState {
  coop?: Likert;
  luckTolerance?: Likert;
  complexity?: Likert;
  rulebook?: Likert; // second complexity item (willingness to read a long rulebook)
  social?: Likert;
  playtime?: PlaytimePref;
  aesthetic?: Likert;
  groupSize?: number;
  likesMost: string[];
}

export interface GuestState {
  version: 1;
  likes: LikedGame[]; // index 0 = rank 1
  survey: SurveyState;
  surveyDone: boolean;
  filters: Filters;
  filtersTouched: boolean; // once the user edits filters, stop pre-filling them from the survey
  dismissed: number[];
}

const KEY = "bgr:guest:v1";
export const EMPTY_STATE: GuestState = {
  version: 1,
  likes: [],
  survey: { likesMost: [] },
  surveyDone: false,
  filters: {},
  filtersTouched: false,
  dismissed: [],
};

let memoryFallback: GuestState = EMPTY_STATE;

function read(): GuestState {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return memoryFallback;
    const parsed = JSON.parse(raw) as GuestState;
    if (parsed?.version !== 1 || !Array.isArray(parsed.likes)) return memoryFallback;
    // Migrate the old single-value player filter (saved before ranges existed).
    const old = parsed.filters as Filters & { playerCount?: number };
    if (old && typeof old.playerCount === "number") {
      const { playerCount, ...rest } = old;
      parsed.filters = { ...rest, minPlayers: playerCount, maxPlayers: playerCount };
    }
    return { ...EMPTY_STATE, ...parsed, survey: { ...EMPTY_STATE.survey, ...parsed.survey } };
  } catch {
    return memoryFallback;
  }
}

function write(state: GuestState) {
  memoryFallback = state;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // storage blocked or full: keep the in-memory copy for this page view
  }
}

/** [state, update, loaded]. `loaded` is false during the first render (server has no localStorage). */
export function useGuestState(): [GuestState, (fn: (s: GuestState) => GuestState) => void, boolean] {
  const [state, setState] = useState<GuestState>(EMPTY_STATE);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setState(read());
    setLoaded(true);
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY) setState(read());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const update = useCallback((fn: (s: GuestState) => GuestState) => {
    setState((prev) => {
      const next = fn(prev);
      write(next);
      return next;
    });
  }, []);

  return [state, update, loaded];
}

export function clearGuestState() {
  memoryFallback = EMPTY_STATE;
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}

/** Two complexity items are averaged (rounded) into the one complexity target the engine uses. */
export function toEngineSurvey(s: SurveyState): SurveyAnswers {
  const cx = [s.complexity, s.rulebook].filter((v): v is Likert => v !== undefined);
  const complexity = cx.length ? (Math.round(cx.reduce((a, b) => a + b, 0) / cx.length) as Likert) : undefined;
  return {
    coop: s.coop,
    luckTolerance: s.luckTolerance,
    complexity,
    social: s.social,
    playtime: s.playtime,
    aesthetic: s.aesthetic,
    groupSize: s.groupSize,
  };
}

/** Sensible filter defaults from the survey: group size -> players, session length -> playtime range. */
export function filtersFromSurvey(s: SurveyState): Filters {
  const byPlaytime: Record<PlaytimePref, { minPlaytime?: number; maxPlaytime?: number }> = {
    short: { maxPlaytime: 30 },
    medium: { maxPlaytime: 60 },
    long: { minPlaytime: 60, maxPlaytime: 120 },
    epic: { minPlaytime: 120 },
  };
  return {
    minPlayers: s.groupSize,
    maxPlayers: s.groupSize,
    ...(s.playtime ? byPlaytime[s.playtime] : {}),
  };
}
