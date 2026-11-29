"use client";
import { useState } from "react";
import type { RecommendResult } from "@/lib/api";
import { RESPONSE_LABELS, RESPONSES, type FeedbackResponse } from "@/lib/feedback";
import { CoverImage } from "./CoverImage";

const range = (a: number | null, b: number | null) => (a === null && b === null ? null : a === b || b === null ? `${a}` : a === null ? `${b}` : `${a}–${b}`);

function complexityWord(w: number): string {
  if (w < 1.8) return "light";
  if (w < 2.6) return "medium-light";
  if (w < 3.3) return "medium";
  if (w < 4) return "medium-heavy";
  return "heavy";
}

interface Props {
  result: RecommendResult;
  position: number;
  onDismiss: () => void;
  debug: boolean;
  feedback: FeedbackResponse | null;
  onFeedback: (r: FeedbackResponse | null) => void;
}

export function ResultCard({ result, position, onDismiss, debug, feedback, onFeedback }: Props) {
  const [open, setOpen] = useState(false);
  const { game: g, explanation: ex, breakdown: b } = result;
  const players = range(g.minPlayers, g.maxPlayers);
  const time = range(g.minPlaytime, g.maxPlaytime);

  return (
    <li className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
      <div className="flex gap-5">
        <CoverImage src={g.imageUrl} name={g.name} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-4">
            <h2 className="text-lg font-semibold">
              <span className="mr-2 text-stone-400">{position}.</span>
              <a
                href={`https://boardgamegeek.com/boardgame/${g.id}`}
                target="_blank"
                rel="noreferrer"
                className="hover:underline"
              >
                {g.name}
              </a>{" "}
              {g.year !== null && <span className="font-normal text-stone-500">({g.year})</span>}
            </h2>
            <button
              onClick={onDismiss}
              className="shrink-0 rounded-md border border-stone-300 px-3 py-1 text-sm text-stone-600 hover:bg-stone-100"
            >
              Not interested
            </button>
          </div>
          <p className="mt-1 text-sm text-stone-500">
            {[
              players && `${players} players`,
              time && `${time} min`,
              g.weight !== null && `complexity ${g.weight.toFixed(1)}/5 (${complexityWord(g.weight)})`,
              `BGG rank #${g.rank}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p className="mt-3">{ex.headline}</p>
          <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="mt-2 text-sm text-accent underline">
            {open ? "Hide details" : "Why this?"}
          </button>
          {open && (
            <div className="mt-3 space-y-2 rounded-md bg-stone-50 p-4 text-sm text-stone-700">
              <ul className="list-disc space-y-1 pl-5">
                {ex.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
              {ex.sharedFeatures.length > 0 && (
                <p className="text-stone-500">
                  Shared traits:{" "}
                  {ex.sharedFeatures.map((f) => `${f.label} (your #${f.ranks.join(", #")})`).join("; ")}
                </p>
              )}
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label={`Your take on ${g.name}`}>
            <span className="mr-1 text-xs text-stone-500">Your take (anonymous, helps tuning):</span>
            {RESPONSES.map((r) => (
              <button
                key={r}
                onClick={() => onFeedback(feedback === r ? null : r)}
                aria-pressed={feedback === r}
                className={`rounded-full border px-2.5 py-0.5 text-xs ${
                  feedback === r ? "border-accent bg-accent text-white" : "border-stone-300 text-stone-600 hover:bg-stone-100"
                }`}
              >
                {RESPONSE_LABELS[r]}
              </button>
            ))}
          </div>
          {debug && b && (
            <table className="mt-3 w-full text-left font-mono text-xs text-stone-600">
              <thead>
                <tr className="text-stone-400">
                  <th>score</th>
                  <th>content</th>
                  <th>cf</th>
                  <th>survey</th>
                  <th>quality</th>
                  <th>−pop</th>
                  <th>−dismiss</th>
                  <th>−family</th>
                  <th>raw content</th>
                  <th>raw cf</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{result.score?.toFixed(3)}</td>
                  <td>{b.content.toFixed(2)}</td>
                  <td>{b.cf.toFixed(2)}</td>
                  <td>{b.survey.toFixed(2)}</td>
                  <td>{b.quality.toFixed(2)}</td>
                  <td>{b.popularity.toFixed(2)}</td>
                  <td>{b.dismissal.toFixed(2)}</td>
                  <td>{b.family}</td>
                  <td>{b.rawContent.toFixed(3)}</td>
                  <td>{b.rawCf.toFixed(3)}</td>
                </tr>
              </tbody>
            </table>
          )}
        </div>
      </div>
    </li>
  );
}
