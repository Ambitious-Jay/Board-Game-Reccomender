/** Data and I/O types for the recommendation engine. The engine is pure: no DB, no network. */

export interface Game {
  id: number; // BGG id
  name: string;
  year: number | null;
  minPlayers: number | null;
  maxPlayers: number | null;
  minPlaytime: number | null; // minutes
  maxPlaytime: number | null; // minutes
  weight: number | null; // BGG complexity 1-5
  bayesRating: number | null;
  numRatings: number;
  rank: number;
  mechanics: string[];
  categories: string[];
  domains: string[];
  imageUrl: string | null;
  family: string | null; // game series key (e.g. "Pandemic"); null if not in a series
  traitCoop: number; // 0 competitive .. 1 cooperative
  traitLuck: number;
  traitSocial: number;
}

/** One row of cf_neighbors. The caller passes every edge that touches a liked or dismissed game. */
export interface CfEdge {
  gameId: number;
  neighborId: number;
  sim: number;
}

/** A game on the user's list. rank 1 = favorite. */
export interface RankedGame {
  gameId: number;
  rank: number;
}

export type Likert = 1 | 2 | 3 | 4 | 5;
export type PlaytimePref = "short" | "medium" | "long" | "epic";

/** All fields optional: a missing answer means "no preference" for that dimension. */
export interface SurveyAnswers {
  coop?: Likert; // 1 = strongly prefer competitive, 3 = no preference, 5 = strongly prefer cooperative
  luckTolerance?: Likert; // 1 = dislike luck deciding outcomes, 5 = happy with lots of luck
  complexity?: Likert; // 1 = very light rules, 5 = very heavy rules
  social?: Likert; // 1 = quiet / little interaction, 5 = lots of negotiation and table talk
  playtime?: PlaytimePref;
  groupSize?: number; // used by the UI to pre-fill the player filters, not by scoring
}

/** Hard request filters (applied before scoring, not after). */
export interface Filters {
  /** Group sizes: the game must support AT LEAST ONE count from minPlayers to maxPlayers
   *  (owner decision 2026-11-28). If only one end is set, the game must support that count. */
  minPlayers?: number;
  maxPlayers?: number;
  /** The game's typical playtime (its max playtime) must be in this range, with a tolerance. Minutes. */
  minPlaytime?: number;
  maxPlaytime?: number;
  maxComplexity?: number; // BGG weight 1-5
}

export interface RecommendInput {
  likes: RankedGame[];
  survey?: SurveyAnswers;
  filters?: Filters;
  dismissed?: number[];
  /** Hidden from results with NO penalty for similar games (used by the offline evaluation). */
  exclude?: number[];
}

export interface ComponentWeights {
  content: number;
  cf: number;
  survey: number;
  quality: number;
}

/** Score components. content/cf/survey/quality/popularity/dismissal are each 0..1 before weighting. */
export interface ScoreBreakdown {
  content: number;
  cf: number;
  survey: number;
  quality: number;
  popularity: number;
  dismissal: number;
  family: number; // 1 if the game is in the same series as one of the user's games, else 0
  rawContent: number; // un-normalized content similarity
  rawCf: number; // un-normalized weighted CF sum
  preMmrScore: number;
  total: number;
}

export type FeatureKind = "mechanic" | "category" | "domain";

export interface SharedFeature {
  label: string;
  kind: FeatureKind;
  ranks: number[]; // ranks of the user's games that have this label
}

export interface Explanation {
  headline: string; // one line for the result card
  reasons: string[]; // all reasons, for the "Why this?" expander
  sharedFeatures: SharedFeature[];
  surveyMatches: string[];
  cfSource?: { gameId: number; name: string; rank: number };
}

export interface Recommendation {
  game: Game;
  score: number;
  breakdown: ScoreBreakdown;
  explanation: Explanation;
}

export interface RecommendOutput {
  results: Recommendation[]; // ordered after MMR; the UI shows 5 at a time
  effectiveWeights: ComponentWeights;
  candidatesAfterFilters: number;
  warnings: string[];
}
