"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { FiltersForm } from "@/components/FiltersForm";
import { ResultCard } from "@/components/ResultCard";
import type { RecommendRequest, RecommendResponse } from "@/lib/api";
import type { FeedbackResponse } from "@/lib/feedback";
import { VARIANT_NAMES, type VariantName } from "@/lib/recommend/weights";
import { toEngineSurvey, useAppState } from "@/lib/client/appStore";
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
  const params = useSearchParams();
  const debug = params.get("debug") === "1";
  const v = params.get("variant") as VariantName | null;
  const variant: VariantName = v && VARIANT_NAMES.includes(v) ? v : "default";
  const [state, update, loaded] = useAppState();
  const [data, setData] = useState<RecommendResponse | null>(null);
  // Anonymous feedback: a new random session id for every results list (no account link).
  const [feedbackSession, setFeedbackSession] = useState<{ id: string; answers: Record<number, FeedbackResponse> } | null>(null);
  const [feedbackError, setFeedbackError] = useState(false);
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
      variant,
    };
  }, [loaded, state.likes, state.survey, state.filters, state.dismissed, debug, variant]);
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
        setFeedbackSession({ id: crypto.randomUUID(), answers: {} });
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
        <p>Add a game you like to get recommendations.</p>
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
  const giveFeedback = (gameId: number, response: FeedbackResponse | null) => {
    if (!feedbackSession || !data || !request) return;
    const answers = { ...feedbackSession.answers };
    if (response) answers[gameId] = response;
    else delete answers[gameId];
    setFeedbackSession({ ...feedbackSession, answers });
    fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: feedbackSession.id,
        variant,
        likes: request.likes.map((l) => l.gameId),
        survey: request.survey ?? {},
        filters: request.filters ?? {},
        shown: data.results.map((r) => r.game.id),
        gameId,
        response,
      }),
    })
      .then((res) => setFeedbackError(!res.ok))
      .catch(() => setFeedbackError(true));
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
          <span className="font-medium">
            {state.likes.length === 1 ? `Traits of ${state.likes[0]!.name}:` : "Traits your favorites share:"}
          </span>{" "}
          {data.sharedTraits.join(", ")}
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

      {feedbackError && (
        <p className="mt-4 text-sm text-red-700">Your feedback could not be saved. Try the button again in a moment.</p>
      )}
      {variant !== "default" && (
        <p className="mt-4 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-900">
          Test variant: <span className="font-mono">{variant}</span>
        </p>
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
          <ResultCard
            key={r.game.id}
            result={r}
            position={i + 1}
            debug={debug}
            onDismiss={() => dismiss(r.game.id, r.game.name)}
            feedback={feedbackSession?.answers[r.game.id] ?? null}
            onFeedback={(resp) => giveFeedback(r.game.id, resp)}
          />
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
