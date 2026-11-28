"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FiltersForm } from "@/components/FiltersForm";
import { Likert } from "@/components/Likert";
import { MIN_LIKES } from "@/lib/recommend/recommend";
import { filtersFromSurvey, LIKES_MOST, useGuestState, type SurveyState } from "@/lib/client/guestStore";
import type { PlaytimePref } from "@/lib/recommend/types";

const PLAYTIME_OPTIONS: { v: PlaytimePref; label: string }[] = [
  { v: "short", label: "30 minutes or less" },
  { v: "medium", label: "30 to 60 minutes" },
  { v: "long", label: "1 to 2 hours" },
  { v: "epic", label: "More than 2 hours" },
];

export default function SurveyPage() {
  const [state, update, loaded] = useGuestState();
  const router = useRouter();
  const s = state.survey;

  /** Survey edits also re-fill the filters until the user changes a filter by hand. */
  const setSurvey = (patch: Partial<SurveyState>) =>
    update((st) => {
      const survey = { ...st.survey, ...patch };
      return { ...st, survey, filters: st.filtersTouched ? st.filters : filtersFromSurvey(survey) };
    });

  if (loaded && state.likes.length < MIN_LIKES) {
    return (
      <div className="rounded-lg border border-stone-200 bg-white p-8 text-center">
        <p>Add at least {MIN_LIKES} games first.</p>
        <Link href="/build" className="mt-4 inline-block text-accent underline">
          Go to your game list
        </Link>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-2xl font-semibold">2. What do you enjoy?</h1>
      <p className="mt-2 text-stone-600">All questions are optional. Skip any that you have no opinion on.</p>

      <div className="mt-6 space-y-4">
        <Likert
          name="coop"
          question="Do you prefer to play against each other or together?"
          left="Against the other players"
          right="Together against the game"
          hint="3 means no preference."
          value={s.coop}
          onChange={(coop) => setSurvey({ coop })}
        />
        <Likert
          name="luck"
          question="How do you feel when dice or card draws decide the winner?"
          left="It frustrates me"
          right="I enjoy the surprise"
          value={s.luckTolerance}
          onChange={(luckTolerance) => setSurvey({ luckTolerance })}
        />
        <Likert
          name="complexity"
          question="How much rules depth do you like?"
          left="Simple: learn in 5 minutes"
          right="Deep: many systems to master"
          value={s.complexity}
          onChange={(complexity) => setSurvey({ complexity })}
        />
        <Likert
          name="rulebook"
          question="How do you feel about a long rulebook?"
          left="I avoid it"
          right="Reading it is part of the fun"
          value={s.rulebook}
          onChange={(rulebook) => setSurvey({ rulebook })}
        />
        <Likert
          name="social"
          question="How much talking, deal-making, or bluffing do you want at the table?"
          left="Quiet focus"
          right="Constant table talk"
          value={s.social}
          onChange={(social) => setSurvey({ social })}
        />

        <fieldset className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
          <legend className="sr-only">Typical session length</legend>
          <p className="font-medium">How long is a typical game session for you?</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {PLAYTIME_OPTIONS.map((o) => (
              <button
                key={o.v}
                onClick={() => setSurvey({ playtime: s.playtime === o.v ? undefined : o.v })}
                aria-pressed={s.playtime === o.v}
                className={`rounded-full border px-4 py-1.5 text-sm ${
                  s.playtime === o.v ? "border-accent bg-accent text-white" : "border-stone-300 hover:bg-stone-100"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
        </fieldset>

        <Likert
          name="aesthetic"
          question="How much do components and art matter to you?"
          left="Simple is fine"
          right="Rich, detailed production"
          hint="We store this answer, but our data cannot measure production quality yet, so it does not change results."
          value={s.aesthetic}
          onChange={(aesthetic) => setSurvey({ aesthetic })}
        />

        <fieldset className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
          <legend className="sr-only">Usual group size</legend>
          <p className="font-medium">How many people (you included) usually play?</p>
          <select
            className="mt-3 rounded-md border border-stone-300 bg-white px-3 py-2"
            value={s.groupSize ?? ""}
            onChange={(e) => setSurvey({ groupSize: e.target.value === "" ? undefined : Number(e.target.value) })}
          >
            <option value="">It varies</option>
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </fieldset>

        <fieldset className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
          <legend className="sr-only">What you like most</legend>
          <p className="font-medium">What do you usually like most in a game? (pick any)</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {LIKES_MOST.map((tag) => {
              const on = s.likesMost.includes(tag);
              return (
                <button
                  key={tag}
                  onClick={() => setSurvey({ likesMost: on ? s.likesMost.filter((t) => t !== tag) : [...s.likesMost, tag] })}
                  aria-pressed={on}
                  className={`rounded-full border px-4 py-1.5 text-sm ${
                    on ? "border-accent bg-accent text-white" : "border-stone-300 hover:bg-stone-100"
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </fieldset>

        <section className="rounded-lg border border-stone-200 bg-stone-50 p-5">
          <h2 className="font-medium">Filters for this search</h2>
          <p className="mt-1 text-sm text-stone-500">
            Results must fit these. We fill them in from your answers above; change them as you like.
          </p>
          <div className="mt-4">
            <FiltersForm
              value={state.filters}
              onChange={(filters) => update((st) => ({ ...st, filters, filtersTouched: true }))}
            />
          </div>
        </section>
      </div>

      <div className="mt-8 flex justify-between">
        <Link href="/build" className="rounded-lg border border-stone-300 px-5 py-2.5 hover:bg-stone-100">
          ← Back to your games
        </Link>
        <button
          onClick={() => {
            update((st) => ({ ...st, surveyDone: true }));
            router.push("/results");
          }}
          className="rounded-lg bg-accent px-5 py-2.5 font-medium text-white shadow-sm hover:bg-accent-dark"
        >
          See recommendations →
        </button>
      </div>
    </div>
  );
}
