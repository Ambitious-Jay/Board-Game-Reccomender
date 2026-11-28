"use client";
import type { Filters } from "@/lib/recommend/types";

interface Props {
  value: Filters;
  onChange: (f: Filters) => void;
  compact?: boolean;
}

const PLAYERS = Array.from({ length: 10 }, (_, i) => i + 1);
const PLAYTIMES = [15, 30, 45, 60, 90, 120, 180, 240];
const COMPLEXITY = [
  { v: 1.5, label: "Very light (1.5)" },
  { v: 2, label: "Light (2.0)" },
  { v: 2.5, label: "Medium-light (2.5)" },
  { v: 3, label: "Medium (3.0)" },
  { v: 3.5, label: "Medium-heavy (3.5)" },
  { v: 4, label: "Heavy (4.0)" },
];

const minutes = (m: number) => (m < 60 ? `${m} min` : m === 60 ? "1 hour" : `${m / 60} hours`);
const num = (s: string) => (s === "" ? undefined : Number(s));

type RangeKey = ["minPlayers", "maxPlayers"] | ["minPlaytime", "maxPlaytime"];

/** Hard request filters. "Any" removes one end of a range. */
export function FiltersForm({ value, onChange, compact }: Props) {
  const sel = "rounded-md border border-stone-300 bg-white px-2.5 py-2 text-sm";

  /** Set one end of a range; if the ends cross, move the other end to match. */
  const setEnd = ([lo, hi]: RangeKey, end: "lo" | "hi", v: number | undefined) => {
    const next: Filters = { ...value, [end === "lo" ? lo : hi]: v };
    const a = next[lo];
    const b = next[hi];
    if (a !== undefined && b !== undefined && a > b) {
      if (end === "lo") next[hi] = a;
      else next[lo] = b;
    }
    onChange(next);
  };

  const range = (label: string, keys: RangeKey, options: number[], fmt: (n: number) => string, joiner: string) => (
    <fieldset className="flex flex-col gap-1 text-sm text-stone-600">
      <legend className="mb-1">{label}</legend>
      <div className="flex items-center gap-2">
        <select aria-label={`${label}: from`} className={sel} value={value[keys[0]] ?? ""} onChange={(e) => setEnd(keys, "lo", num(e.target.value))}>
          <option value="">Any</option>
          {options.map((n) => (
            <option key={n} value={n}>
              {fmt(n)}
            </option>
          ))}
        </select>
        <span>{joiner}</span>
        <select aria-label={`${label}: to`} className={sel} value={value[keys[1]] ?? ""} onChange={(e) => setEnd(keys, "hi", num(e.target.value))}>
          <option value="">Any</option>
          {options.map((n) => (
            <option key={n} value={n}>
              {fmt(n)}
            </option>
          ))}
        </select>
      </div>
    </fieldset>
  );

  return (
    <div className={`flex flex-wrap gap-x-8 gap-y-4 ${compact ? "items-end" : ""}`}>
      {range("Players", ["minPlayers", "maxPlayers"], PLAYERS, String, "to")}
      {range("Playtime", ["minPlaytime", "maxPlaytime"], PLAYTIMES, minutes, "to")}
      <fieldset className="flex flex-col gap-1 text-sm text-stone-600">
        <legend className="mb-1">Max complexity</legend>
        <select aria-label="Max complexity" className={sel} value={value.maxComplexity ?? ""} onChange={(e) => onChange({ ...value, maxComplexity: num(e.target.value) })}>
          <option value="">Any</option>
          {COMPLEXITY.map((c) => (
            <option key={c.v} value={c.v}>
              {c.label}
            </option>
          ))}
        </select>
      </fieldset>
      <p className="w-full text-xs text-stone-500">
        A player range means the game must work for at least one group size in it (for example, 5 to 8 includes a 2–5 player game).
      </p>
    </div>
  );
}
