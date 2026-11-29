"use client";
import { useState } from "react";
import { MAX_PROFILE_NAME, MAX_PROFILES, useAppState, useProfiles } from "@/lib/client/appStore";

/**
 * Switch between profiles (each has its own games, survey, filters and "not interested" list),
 * e.g. "For me" and "Game night group". Shown on the list, survey and results pages.
 */
export function ProfileBar() {
  const [, , loaded] = useAppState();
  const { profiles, activeId, canCreate, switchTo, create, rename, remove } = useProfiles();
  const [mode, setMode] = useState<"view" | "new" | "rename">("view");
  const [name, setName] = useState("");
  if (!loaded) return <div className="mb-6 h-10" />;

  const active = profiles.find((p) => p.id === activeId)!;
  const btn = "rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-100 disabled:opacity-40";
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (mode === "new") create(name);
    else rename(activeId, name);
    setMode("view");
  };

  return (
    <div className="mb-6 flex flex-wrap items-center gap-2 rounded-lg border border-stone-200 bg-stone-50 px-4 py-3 text-sm">
      <span className="text-stone-600">Profile:</span>
      {mode === "view" ? (
        <>
          <select
            aria-label="Profile"
            value={activeId}
            onChange={(e) => switchTo(e.target.value)}
            className="rounded-md border border-stone-300 bg-white px-3 py-1.5 font-medium"
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.likes.length} game{p.likes.length === 1 ? "" : "s"})
              </option>
            ))}
          </select>
          <button className={btn} disabled={!canCreate} onClick={() => (setName(""), setMode("new"))}
            title={canCreate ? undefined : `At most ${MAX_PROFILES} profiles`}>
            New profile
          </button>
          <button className={btn} onClick={() => (setName(active.name), setMode("rename"))}>
            Rename
          </button>
          <button
            className={btn}
            disabled={profiles.length <= 1}
            onClick={() => {
              if (window.confirm(`Delete the profile "${active.name}" and its list and survey?`)) remove(activeId);
            }}
          >
            Delete
          </button>
          <span className="ml-auto text-xs text-stone-500">Each profile has its own games, survey, and filters.</span>
        </>
      ) : (
        <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
          <input
            autoFocus
            aria-label={mode === "new" ? "New profile name" : "Profile name"}
            value={name}
            maxLength={MAX_PROFILE_NAME}
            placeholder={mode === "new" ? "e.g. Game night group" : ""}
            onChange={(e) => setName(e.target.value)}
            className="rounded-md border border-stone-300 bg-white px-3 py-1.5"
          />
          <button type="submit" disabled={!name.trim()} className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white hover:bg-accent-dark disabled:opacity-50">
            {mode === "new" ? "Create" : "Save name"}
          </button>
          <button type="button" className={btn} onClick={() => setMode("view")}>
            Cancel
          </button>
        </form>
      )}
    </div>
  );
}
