/**
 * ALL tunable numbers for the recommender live here (CLAUDE.md rule).
 * Exception by design: mechanic -> trait mappings live in featureMaps.json, because the Python
 * pipeline reads them to precompute trait_* columns.
 * Every value is a starting ASSUMPTION (PLAN.md section 8) to be tuned in friend testing.
 */

export const WEIGHTS = {
  /** Only games with at least this many BGG ratings are recommended. All catalog games can be searched and
   *  liked. Below ~100 ratings, CF data is thin (see pipeline/build_cf.py). Keep equal to
   *  NEIGHBOR_MIN_RATINGS in pipeline/cf_lib.py (pipeline/check.py verifies this). */
  minRatingsToRecommend: 100,

  /** Rank weight of the user's i-th game: 1 / rank^exponent, then normalized. 0.5 = 1/sqrt(rank). */
  rankExponent: 0.5,

  /** Top-level score components (sum to 1). If there is no usable survey, survey -> 0 and the rest renormalize. */
  components: {
    content: 0.45,
    cf: 0.35,
    survey: 0.15,
    quality: 0.05,
  },

  /** Subtracted: weight * normalized log(num_ratings). Keeps results from being all famous games. */
  popularityPenalty: 0.05,

  /** Subtracted: weight * max similarity to any dismissed game. */
  dismissalPenalty: 0.35,
  /** How dismissal similarity mixes content and CF similarity (content share; CF gets the rest). */
  dismissalContentShare: 0.5,

  /** Subtracted if the candidate is in the same series (family) as one of the user's games,
   *  so 4 Pandemic spin-offs do not fill the list of a Pandemic fan. */
  familyPenalty: 0.15,

  /** Sub-weights inside content similarity. Categories below mechanics so genre does not dominate. */
  content: {
    mechanics: 1.0,
    categories: 0.5,
    domains: 0.25,
    numeric: 0.5,
  },

  /** Sub-weights inside the numeric closeness part of content similarity. */
  numeric: {
    weight: 1.0,
    playtime: 0.6,
    maxPlayers: 0.2,
    year: 0.1,
  },
  /** Scales for numeric closeness: a difference this large gives closeness 0. */
  numericScale: {
    weight: 2.0, // BGG weight points
    playtimeLogRatio: Math.log(4), // 4x longer/shorter -> 0
    maxPlayers: 6, // compared after capping at 8
    year: 30,
  },

  /** Quality prior: bayes rating mapped linearly from [low, high] to [0, 1]. */
  quality: { low: 5.5, high: 8.0 },

  /** Survey dimension weights inside survey_fit. (No aesthetic dimension: the data cannot measure art
   *  or production quality, so the owner removed that question on 2026-11-28.) */
  survey: {
    coop: 1.0,
    luck: 1.0,
    complexity: 1.0,
    social: 1.0,
    playtime: 0.7,
  },
  /** Survey answer -> target value maps (index 0 = answer 1). */
  surveyTargets: {
    complexityWeight: [1.3, 1.9, 2.5, 3.2, 4.0],
    complexityScale: 1.5, // weight points off target -> closeness 0
    social: [0.18, 0.25, 0.4, 0.65, 0.9], // trait_social is ~0.18 for quiet games, ~0.9 for party games
    socialScale: 0.6,
    luckMaxAccepted: [0.3, 0.45, 0.6, 0.8, 1.0], // luck above this is penalized
    luckScale: 0.4,
    playtimeMinutes: { short: 25, medium: 45, long: 90, epic: 150 },
    playtimeLogScale: Math.log(3),
  },

  /** Hard filter tolerances. */
  filters: {
    playtimeTolerance: 0.25, // allow playtime up to max * 1.25 and down to min * 0.75
    complexityTolerance: 0.25, // allow weight up to limit + 0.25
  },

  /** Diversity re-rank. */
  mmr: { lambda: 0.7, poolSize: 30 },

  /** Explanations. */
  explain: {
    maxSharedFeatures: 3,
    /** Domain labels are broad; down-weight them when choosing what to mention. */
    kindWeight: { mechanic: 1.0, category: 0.7, domain: 0.3 },
    /** Show the CF reason only if CF gave at least this share of the positive score and raw sim is real. */
    cfMinShare: 0.2,
    cfMinSim: 0.05,
    /** Show a survey match only if closeness is at least this. */
    surveyMinCloseness: 0.8,
    /** ...and only if it is this much above the median closeness of all candidates. A match most games
     *  have (e.g. "competitive play": most games are competitive) says nothing, so it is not shown. */
    surveyMinLift: 0.15,
  },

  /** Trait summary (section 8.3): smoothed log-lift. */
  traitSummary: { smoothing: 2, minShare: 0.5, maxTraits: 6 },
};

export type Weights = typeof WEIGHTS;

/**
 * Named weight variants for testing (PLAN.md section 12, genre over-reliance check). Each variant is a
 * change on top of WEIGHTS. Choose one with /results?variant=<name>; feedback rows record the variant.
 * "content-only" and "cf-only" are for the offline hold-out comparison (scripts/eval-offline.ts).
 */
export const VARIANTS = {
  default: {},
  "no-categories": { content: { ...WEIGHTS.content, categories: 0 } },
  "double-categories": { content: { ...WEIGHTS.content, categories: WEIGHTS.content.categories * 2 } },
  "content-only": { components: { ...WEIGHTS.components, cf: 0 } },
  "cf-only": { components: { ...WEIGHTS.components, content: 0 } },
} satisfies Record<string, Partial<Weights>>;

export type VariantName = keyof typeof VARIANTS;
export const VARIANT_NAMES = Object.keys(VARIANTS) as VariantName[];

export function weightsFor(variant: VariantName = "default"): Weights {
  return { ...WEIGHTS, ...VARIANTS[variant] };
}
