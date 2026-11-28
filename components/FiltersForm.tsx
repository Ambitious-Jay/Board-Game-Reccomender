"use client";
import type { Filters } from "@/lib/recommend/types";

interface Props {
  value: Filters;
  onChange: (f: Filters) => void;
  compact?: boolean;
}

const PLAYTIMES = [15, 30, 45, 60, 90, 120, 180];
const COMPLEXITY = [
  { v: 1.5, label: "Very light (1.5)" },
  { v: 2, label: "Light (2.0)" },
  { v: 2.5, label: "Medium-light (2.5)" },
  { v: 3, label: "Medium (3.0)" },
  { v: 3.5, label: "Medium-heavy (3.5)" },
  { v: 4, label: "Heavy (4.0)" },
];

/** Hard request filters. "Any" removes a filter. */
export function FiltersForm({ value, onChange, compact }: Props) {
  const sel = "rounded-md border border-stone-300 bg-white px-3 py-2 text-sm";
  const num = (s: string) => (s === "" ? undefined : Number(s));
  return (
    <div className={`flex flex-wrap gap-4 ${compact ? "items-end" : ""}`}>
      <label className="flex flex-col gap-1 text-sm text-stone-600">
        Players
        <select className={sel} value={value.playerCount ?? ""} onChange={(e) => onChange({ ...value, playerCount: num(e.target.value) })}>
          <option value="">Any</option>
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n} player{n > 1 ? "s" : ""}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm text-stone-600">
        Max playtime
        <select className={sel} value={value.maxPlaytime ?? ""} onChange={(e) => onChange({ ...value, maxPlaytime: num(e.target.value) })}>
          <option value="">Any</option>
          {PLAYTIMES.map((m) => (
            <option key={m} value={m}>
              {m < 60 ? `${m} min` : m === 60 ? "1 hour" : `${m / 60} hours`}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm text-stone-600">
        Max complexity
        <select className={sel} value={value.maxComplexity ?? ""} onChange={(e) => onChange({ ...value, maxComplexity: num(e.target.value) })}>
          <option value="">Any</option>
          {COMPLEXITY.map((c) => (
            <option key={c.v} value={c.v}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
