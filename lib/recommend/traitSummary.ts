/**
 * "Traits your favorites share" (PLAN.md 8.3). Smoothed log-lift versus the catalog base rate:
 *   lift = log((c + a*p) / (n + a)) - log(p)
 * c = rank-weighted count among favorites (weights scaled to sum to n), n = list size,
 * p = catalog base rate, a = smoothing. Only labels shared by at least minShare of the list.
 * Phrase in the UI as "traits your favorites share", never as a statistical finding.
 */
import { KINDS, labelsOf, type CatalogIndex } from "./catalog";
import { rankWeights } from "./recommend";
import type { FeatureKind, RankedGame } from "./types";
import { WEIGHTS, type Weights } from "./weights";

export interface SharedTrait {
  label: string;
  kind: FeatureKind;
  count: number; // unweighted number of the user's games with this label
  lift: number;
}

export interface TraitSummary {
  shared: SharedTrait[];
  averages: { coop: number; luck: number; social: number; weight: number | null; playtime: number | null };
}

export function summarizeTraits(index: CatalogIndex, likes: RankedGame[], W: Weights = WEIGHTS): TraitSummary {
  const ranked = rankWeights(likes.filter((l) => index.games.has(l.gameId)), W);
  const n = ranked.length;
  const a = W.traitSummary.smoothing;
  const shared: SharedTrait[] = [];
  if (n > 0) {
    for (const kind of KINDS) {
      const wsum = new Map<string, number>();
      const cnt = new Map<string, number>();
      for (const l of ranked) {
        for (const label of labelsOf(index.games.get(l.gameId)!, kind)) {
          wsum.set(label, (wsum.get(label) ?? 0) + l.w * n);
          cnt.set(label, (cnt.get(label) ?? 0) + 1);
        }
      }
      for (const [label, c] of wsum) {
        const count = cnt.get(label)!;
        if (count / n < W.traitSummary.minShare) continue;
        const p = (index.docFreq[kind].get(label) ?? 0) / index.size;
        if (p <= 0) continue;
        const lift = Math.log((c + a * p) / (n + a)) - Math.log(p);
        if (lift > 0) shared.push({ label, kind, count, lift });
      }
    }
  }
  shared.sort((x, y) => y.lift - x.lift || x.label.localeCompare(y.label));

  const avg = (f: (id: number) => number | null) => {
    let s = 0;
    let w = 0;
    for (const l of ranked) {
      const v = f(l.gameId);
      if (v !== null) {
        s += l.w * v;
        w += l.w;
      }
    }
    return w > 0 ? s / w : null;
  };
  const g = (id: number) => index.games.get(id)!;
  return {
    shared: shared.slice(0, W.traitSummary.maxTraits),
    averages: {
      coop: avg((id) => g(id).traitCoop) ?? 0,
      luck: avg((id) => g(id).traitLuck) ?? 0,
      social: avg((id) => g(id).traitSocial) ?? 0,
      weight: avg((id) => g(id).weight),
      playtime: avg((id) => g(id).maxPlaytime ?? g(id).minPlaytime),
    },
  };
}
