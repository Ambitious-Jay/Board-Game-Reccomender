"use client";
import type { Likert as LikertValue } from "@/lib/recommend/types";

interface Props {
  name: string;
  question: string;
  left: string;
  right: string;
  value: LikertValue | undefined;
  onChange: (v: LikertValue | undefined) => void;
  hint?: string;
}

/** A 5-point scale with labeled ends. Answering is optional; "Clear" removes the answer. */
export function Likert({ name, question, left, right, value, onChange, hint }: Props) {
  return (
    <fieldset className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
      <legend className="sr-only">{question}</legend>
      <div className="flex items-start justify-between gap-4">
        <p className="font-medium">{question}</p>
        {value !== undefined && (
          <button onClick={() => onChange(undefined)} className="text-xs text-stone-500 underline">
            Clear
          </button>
        )}
      </div>
      {hint && <p className="mt-1 text-sm text-stone-500">{hint}</p>}
      <div className="mt-4 flex items-center gap-3">
        <span className="w-44 text-right text-sm text-stone-600">{left}</span>
        <div className="flex flex-1 justify-between">
          {([1, 2, 3, 4, 5] as const).map((v) => (
            <label key={v} className="flex cursor-pointer flex-col items-center gap-1">
              <input
                type="radio"
                name={name}
                checked={value === v}
                onChange={() => onChange(v)}
                className="h-5 w-5 accent-[var(--color-accent)]"
              />
              <span className="text-xs text-stone-400">{v}</span>
            </label>
          ))}
        </div>
        <span className="w-44 text-sm text-stone-600">{right}</span>
      </div>
    </fieldset>
  );
}
