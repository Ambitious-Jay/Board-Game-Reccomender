"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { FiltersForm } from "@/components/FiltersForm";
import { ResultCard } from "@/components/ResultCard";
import type { RecommendRequest, RecommendResponse } from "@/lib/api";
import { toEngineSurvey, useGuestState } from "@/lib/client/guestStore";
import { MIN_LIKES } from "@/lib/recommend/recommend";

const PAGE = 5;

export default function ResultsPage() {
  return (
    <Suspense fallback={<p className="text-stone-500">Loading…</p>}>
      <Results />
    </Suspense>
  );
}

function Results() {
  const debug = useSearchParams().get("debug") === "1";
  const [state, update, loaded] = useGuestState();
  const [data, setData] = useState<RecommendResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [visible, setVisible] = useState(PAGE);
  const [lastDismissed, setLastDismissed] = useState<{ id: number; name: string } | null>(null);

  const request: RecommendRequest | null = useMemo(() => {
    if (!loaded || state.likes.length < MIN_LIKES) return null;
    return {
      likes: state.likes.map((g, i) => ({ gameId: g.id, rank: i + 1 })),
      survey: toEngineSurvey(state.survey),
      filters: state.filters,
      dismissed: state.dismissed,
      debug,
    };
  }, [loaded, state.likes, state.survey, state.filters, state.dismissed, debug]);
  const requestKey = request ? JSON.stringify(request) : null;

  useEffect(() => {
    if (!requestKey) return;
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    fetch("/api/recommend", { method: "POST", headers: { "Content-Type": "application/json" }, body: requestKey, signal: ctrl.signal })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? `request failed (${res.status})`);
        setData(body as RecommendResponse);
      })
      .catch((err: Error) => {
        if (err.name !== "AbortError") setError(err.message);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [requestKey]);

  if (loaded && state.likes.length < MIN_LIKES) {
    return (
      <div className="rounded-lg border border-stone-200 bg-white p-8 text-center">
        <p>Add at least {MIN_LIKES} games to get recommendations.</p>
        <Link href="/build" className="mt-4 inline-block text-accent underline">
          Go to your game list
        </Link>
      </div>
    );
  }

  const results = data?.results ?? [];
  const shown = results.slice(0, visible);

  const dismiss = (id: number, name: string) => {
    update((s) => ({ ...s, dismissed: s.dismissed.includes(id) ? s.dismissed : [...s.dismissed, id] }));
    setLastDismissed({ id, name });
  };
  const undoDismiss = () => {
    if (!lastDismissed) return;
    update((s) => ({ ...s, dismissed: s.dismissed.filter((d) => d !== lastDismissed.id) }));
    setLastDismissed(null);
  };

  return (
    <div>
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold">3. Recommendations</h1>
          <p className="mt-2 text-stone-600">
            Based on {state.likes.map((g, i) => `#${i + 1} ${g.name}`).join(", ")}.{" "}
            <Link href="/build" className="text-accent underline">
              Edit list
            </Link>{" "}
            ·{" "}
            <Link href="/survey" className="text-accent underline">
              Edit survey
            </Link>
          </p>
        </div>
      </div>

      {data && data.sharedTraits.length > 0 && (
        <p className="mt-4 text-sm text-stone-600">
          <span className="font-medium">Traits your favorites share:</span> {data.sharedTraits.join(", ")}
        </p>
      )}

      <section className="mt-6 rounded-lg border border-stone-200 bg-white p-4">
        <FiltersForm
          compact
          value={state.filters}
          onChange={(filters) => {
            update((s) => ({ ...s, filters, filtersTouched: true }));
            setVisible(PAGE);
          }}
        />
        {state.dismissed.length > 0 && (
          <p className="mt-3 text-sm text-stone-500">
            {state.dismissed.length} game{state.dismissed.length > 1 ? "s" : ""} marked not interested.{" "}
            <button
              className="text-accent underline"
              onClick={() => {
                update((s) => ({ ...s, dismissed: [] }));
                setLastDismissed(null);
              }}
            >
              Clear list
            </button>
          </p>
        )}
      </section>

      {lastDismissed && (
        <div className="mt-4 flex items-center justify-between rounded-lg bg-stone-800 px-4 py-3 text-sm text-white">
          <span>Removed {lastDismissed.name}. Similar games moved down.</span>
          <button onClick={undoDismiss} className="underline">
            Undo
          </button>
        </div>
      )}

      {debug && data?.effectiveWeights && (
        <pre className="mt-4 overflow-auto rounded-lg bg-stone-900 p-4 text-xs text-stone-100">
          {JSON.stringify(
            {
              effectiveWeights: data.effectiveWeights,
              timingMs: data.timingMs,
              candidatesAfterFilters: data.candidatesAfterFilters,
              warnings: data.warnings,
            },
            null,
            2,
          )}
        </pre>
      )}

      {error && (
        <p className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
          {error}. The database may be waking up; reload the page in a few seconds.
        </p>
      )}
      {!data && !error && (
        <p className="mt-8 text-stone-500">Finding games for you… (the first request after a quiet period can take a few seconds)</p>
      )}
      {data && results.length === 0 && (
        <p className="mt-8 rounded-lg border border-dashed border-stone-300 p-6 text-center text-stone-500">
          No games fit these filters. Try a larger player count, playtime, or complexity.
        </p>
      )}

      <ol className={`mt-6 space-y-4 transition-opacity ${loading ? "opacity-60" : ""}`}>
        {shown.map((r, i) => (
          <ResultCard key={r.game.id} result={r} position={i + 1} debug={debug} onDismiss={() => dismiss(r.game.id, r.game.name)} />
        ))}
      </ol>

      {data && results.length > 0 && (
        <div className="mt-6 text-center">
          {visible < results.length ? (
            <button
              onClick={() => setVisible((v) => v + PAGE)}
              className="rounded-lg border border-stone-300 bg-white px-5 py-2.5 font-medium hover:bg-stone-100"
            >
              Show {Math.min(PAGE, results.length - visible)} more
            </button>
          ) : (
            <p className="text-sm text-stone-500">
              That is all {results.length} for this search. Change the filters or your list to see others.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
