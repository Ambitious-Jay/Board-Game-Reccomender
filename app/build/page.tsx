"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { GameSearch } from "@/components/GameSearch";
import { MAX_LIKES, MIN_LIKES } from "@/lib/recommend/recommend";
import { useGuestState, WHY_TAGS, type LikedGame } from "@/lib/client/guestStore";

export default function BuildPage() {
  const [state, update, loaded] = useGuestState();
  const router = useRouter();
  const likes = state.likes;

  const setLikes = (fn: (l: LikedGame[]) => LikedGame[]) => update((s) => ({ ...s, likes: fn(s.likes) }));
  const move = (i: number, d: -1 | 1) =>
    setLikes((l) => {
      const j = i + d;
      if (j < 0 || j >= l.length) return l;
      const next = [...l];
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });
  const toggleTag = (id: number, tag: string) =>
    setLikes((l) =>
      l.map((g) =>
        g.id === id ? { ...g, whyTags: g.whyTags.includes(tag) ? g.whyTags.filter((t) => t !== tag) : [...g.whyTags, tag] } : g,
      ),
    );

  const enough = likes.length >= MIN_LIKES;

  return (
    <div>
      <h1 className="text-2xl font-semibold">1. Games you like</h1>
      <p className="mt-2 text-stone-600">
        Add {MIN_LIKES} to {MAX_LIKES} games and put them in order. Your #1 counts the most.
      </p>

      <div className="mt-6">
        <GameSearch
          excludeIds={likes.map((g) => g.id)}
          disabled={!loaded || likes.length >= MAX_LIKES}
          onSelect={(g) => setLikes((l) => (l.length >= MAX_LIKES ? l : [...l, { ...g, whyTags: [] }]))}
        />
      </div>

      {loaded && likes.length === 0 && (
        <p className="mt-8 rounded-lg border border-dashed border-stone-300 p-6 text-center text-stone-500">
          Your list is empty. Search above to add your first game.
        </p>
      )}

      <ol className="mt-6 space-y-3">
        {likes.map((g, i) => (
          <li key={g.id} className="rounded-lg border border-stone-200 bg-white p-4 shadow-sm">
            <div className="flex items-center gap-4">
              <span className="w-8 text-xl font-semibold text-stone-400">#{i + 1}</span>
              <div className="flex-1">
                <div className="font-medium">
                  {g.name} {g.year !== null && <span className="font-normal text-stone-500">({g.year})</span>}
                </div>
              </div>
              <div className="flex gap-1">
                <button
                  onClick={() => move(i, -1)}
                  disabled={i === 0}
                  aria-label={`Move ${g.name} up`}
                  className="rounded border border-stone-300 px-2.5 py-1 text-sm hover:bg-stone-100 disabled:opacity-30"
                >
                  ↑
                </button>
                <button
                  onClick={() => move(i, 1)}
                  disabled={i === likes.length - 1}
                  aria-label={`Move ${g.name} down`}
                  className="rounded border border-stone-300 px-2.5 py-1 text-sm hover:bg-stone-100 disabled:opacity-30"
                >
                  ↓
                </button>
                <button
                  onClick={() => setLikes((l) => l.filter((x) => x.id !== g.id))}
                  aria-label={`Remove ${g.name}`}
                  className="ml-2 rounded border border-stone-300 px-2.5 py-1 text-sm text-stone-600 hover:bg-red-50 hover:text-red-700"
                >
                  Remove
                </button>
              </div>
            </div>
            <div className="mt-3 ml-12 flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs text-stone-500">Why do you like it? (optional)</span>
              {WHY_TAGS.map((tag) => {
                const on = g.whyTags.includes(tag);
                return (
                  <button
                    key={tag}
                    onClick={() => toggleTag(g.id, tag)}
                    aria-pressed={on}
                    className={`rounded-full border px-2.5 py-0.5 text-xs ${
                      on ? "border-accent bg-accent text-white" : "border-stone-300 text-stone-600 hover:bg-stone-100"
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </li>
        ))}
      </ol>

      <div className="mt-8 flex items-center justify-between">
        <p className="text-sm text-stone-500">
          {likes.length} of {MAX_LIKES} games
          {!enough && loaded && ` — add ${MIN_LIKES - likes.length} more to continue`}
        </p>
        {enough ? (
          <button
            onClick={() => router.push("/survey")}
            className="rounded-lg bg-accent px-5 py-2.5 font-medium text-white shadow-sm hover:bg-accent-dark"
          >
            Next: short survey →
          </button>
        ) : (
          <span className="rounded-lg bg-stone-200 px-5 py-2.5 font-medium text-stone-500">Next: short survey →</span>
        )}
      </div>
      {enough && state.surveyDone && (
        <p className="mt-3 text-right text-sm">
          <Link href="/results" className="text-accent underline">
            Skip to results with your saved survey
          </Link>
        </p>
      )}
    </div>
  );
}
