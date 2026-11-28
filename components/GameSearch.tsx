"use client";
import { useEffect, useId, useRef, useState } from "react";
import type { GameSummary, SearchResponse } from "@/lib/api";

interface Props {
  onSelect: (game: GameSummary) => void;
  excludeIds: number[];
  disabled?: boolean;
}

/** Autocomplete against our own catalog. Shows name, year, players (no images, owner decision). */
export function GameSearch({ onSelect, excludeIds, disabled }: Props) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<GameSummary[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setResults([]);
      setStatus("idle");
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setStatus("loading");
      try {
        const res = await fetch(`/api/games/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as SearchResponse;
        setResults(data.games);
        setActive(0);
        setOpen(true);
        setStatus("idle");
      } catch (err) {
        if ((err as Error).name !== "AbortError") setStatus("error");
      }
    }, 200);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  const choose = (g: GameSummary) => {
    if (excludeIds.includes(g.id)) return;
    onSelect(g);
    setQ("");
    setResults([]);
    setOpen(false);
    inputRef.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open || results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const g = results[active];
      if (g) choose(g);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  const showList = open && q.trim().length >= 2;

  return (
    <div className="relative">
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        placeholder={disabled ? "You have 10 games (the maximum)" : "Search for a game, e.g. Catan"}
        disabled={disabled}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => results.length && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={onKeyDown}
        className="w-full rounded-lg border border-stone-300 bg-white px-4 py-3 text-base shadow-sm placeholder:text-stone-400 disabled:bg-stone-100"
      />
      {status === "loading" && <span className="absolute top-3.5 right-4 text-sm text-stone-400">Searching…</span>}
      {status === "error" && (
        <p className="mt-2 text-sm text-red-700">Search is not available right now. Wait a moment and type again.</p>
      )}
      {showList && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-10 mt-1 max-h-80 w-full overflow-auto rounded-lg border border-stone-200 bg-white shadow-lg"
        >
          {results.length === 0 && status === "idle" && (
            <li className="px-4 py-3 text-sm text-stone-500">No games found in our catalog (top 5,000, data from 2022).</li>
          )}
          {results.map((g, i) => {
            const added = excludeIds.includes(g.id);
            return (
              <li
                key={g.id}
                role="option"
                aria-selected={i === active}
                aria-disabled={added}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(g);
                }}
                onMouseEnter={() => setActive(i)}
                className={`flex cursor-pointer justify-between px-4 py-2.5 ${i === active ? "bg-stone-100" : ""} ${
                  added ? "cursor-default text-stone-400" : ""
                }`}
              >
                <span>
                  {g.name} {g.year !== null && <span className="text-stone-500">({g.year})</span>}
                </span>
                <span className="text-sm text-stone-500">
                  {added ? "added" : g.minPlayers && g.maxPlayers ? `${g.minPlayers}–${g.maxPlayers} players` : ""}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
