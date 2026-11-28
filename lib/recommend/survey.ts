/** survey_fit: closeness between a game's derived traits and the user's survey targets. */
import { typicalPlaytime } from "./catalog";
import type { Game, SurveyAnswers } from "./types";
import type { Weights } from "./weights";

export type SurveyDim = "coop" | "luck" | "complexity" | "social" | "playtime" | "aesthetic";

export interface SurveyFit {
  fit: number; // 0..1, weighted mean over the dimensions that apply
  dims: Partial<Record<SurveyDim, number>>; // closeness per dimension, 0..1
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** True if at least one answer can affect scoring. Used to decide whether w_survey is 0. */
export function surveyIsUsable(s: SurveyAnswers | undefined, W: Weights): boolean {
  if (!s) return false;
  return (
    (s.coop !== undefined && s.coop !== 3 && W.survey.coop > 0) ||
    (s.luckTolerance !== undefined && s.luckTolerance !== 5 && W.survey.luck > 0) ||
    (s.complexity !== undefined && W.survey.complexity > 0) ||
    (s.social !== undefined && W.survey.social > 0) ||
    (s.playtime !== undefined && W.survey.playtime > 0)
  );
}

export function surveyFit(game: Game, s: SurveyAnswers, W: Weights): SurveyFit {
  const T = W.surveyTargets;
  const dims: SurveyFit["dims"] = {};

  // Cooperative vs competitive. 3 = no preference -> skipped.
  if (s.coop !== undefined && s.coop !== 3) {
    const target = (s.coop - 1) / 4;
    dims.coop = clamp01(1 - Math.abs(game.traitCoop - target));
  }
  // Luck tolerance is one-sided: luck below the accepted level is fine. 5 = anything goes -> skipped.
  if (s.luckTolerance !== undefined && s.luckTolerance !== 5) {
    const maxOk = T.luckMaxAccepted[s.luckTolerance - 1]!;
    dims.luck = clamp01(1 - Math.max(0, game.traitLuck - maxOk) / T.luckScale);
  }
  if (s.complexity !== undefined && game.weight !== null) {
    const target = T.complexityWeight[s.complexity - 1]!;
    dims.complexity = clamp01(1 - Math.abs(game.weight - target) / T.complexityScale);
  }
  if (s.social !== undefined) {
    const target = T.social[s.social - 1]!;
    dims.social = clamp01(1 - Math.abs(game.traitSocial - target) / T.socialScale);
  }
  const pt = typicalPlaytime(game);
  if (s.playtime !== undefined && pt) {
    const target = T.playtimeMinutes[s.playtime];
    dims.playtime = clamp01(1 - Math.abs(Math.log(pt / target)) / T.playtimeLogScale);
  }
  // Aesthetic: no field in the data measures it (PLAN.md 8.2). Weight is 0 in v1, so it never counts.

  let sum = 0;
  let wsum = 0;
  for (const [dim, value] of Object.entries(dims) as [SurveyDim, number][]) {
    const w = W.survey[dim];
    if (w <= 0) continue;
    sum += w * value;
    wsum += w;
  }
  return { fit: wsum > 0 ? sum / wsum : 0, dims };
}

const COMPLEXITY_WORDS = ["very light", "light", "medium", "medium-heavy", "heavy"];
const PLAYTIME_WORDS = { short: "short games", medium: "games under an hour", long: "1-2 hour games", epic: "long games" };

/** Plain-language phrase for a survey dimension the game matches, or null if the answer is too neutral to mention. */
export function surveyPhrase(dim: SurveyDim, s: SurveyAnswers): string | null {
  switch (dim) {
    case "coop":
      if (s.coop === undefined || s.coop === 3) return null;
      return s.coop > 3 ? "cooperative play" : "competitive play";
    case "luck":
      return s.luckTolerance !== undefined && s.luckTolerance <= 2 ? "low luck" : null;
    case "complexity":
      return s.complexity !== undefined ? `${COMPLEXITY_WORDS[s.complexity - 1]} rules` : null;
    case "social":
      if (s.social === undefined || s.social === 3) return null;
      return s.social > 3 ? "lots of player interaction" : "low table talk";
    case "playtime":
      return s.playtime ? PLAYTIME_WORDS[s.playtime] : null;
    default:
      return null;
  }
}
