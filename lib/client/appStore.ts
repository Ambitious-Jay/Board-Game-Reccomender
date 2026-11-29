"use client";
/**
 * The working state for every page: the user's PROFILES (each with list, survey, filters, dismissals)
 * and which profile is open. Pages work on the open profile through useAppState().
 * - Guest: kept only in this browser's localStorage (PLAN.md section 7).
 * - Signed in: loaded from /api/me/state and saved back (debounced). Nothing is written to
 *   localStorage, so a shared computer does not keep an account's data after sign-out.
 * One module-level store, so all components on a page see the same state.
 */
import { useSyncExternalStore } from "react";
import {
  activeProfile,
  DEFAULT_PROFILE_NAME,
  EMPTY_STATE,
  MAX_PROFILES,
  mergeGuestIntoAccount,
  migrateV1,
  newProfile,
  nextProfileName,
  PLACEHOLDER_ID,
  randomId,
  toSaveBody,
  type AppState,
  type Profile,
  type SurveyState,
} from "@/lib/accountState";
import type { Filters, Likert, PlaytimePref, SurveyAnswers } from "@/lib/recommend/types";

export { LIKES_MOST, MAX_PROFILE_NAME, MAX_PROFILES, WHY_TAGS, type AppState, type LikedGame, type Profile, type SurveyState } from "@/lib/accountState";

export type Mode = "loading" | "guest" | "account";
export type SaveStatus = "idle" | "saving" | "saved" | "error" | "signed-out";

interface Snapshot {
  state: AppState;
  mode: Mode;
  user: { id: string; email: string } | null;
  saveStatus: SaveStatus;
  loadFailed: boolean; // account data could not be loaded: never save (would overwrite real data)
  guestPending: AppState | null; // guest profiles in this browser that the account could import
}

const GUEST_KEY = "bgr:guest:v2";
const GUEST_KEY_V1 = "bgr:guest:v1"; // one list, before profiles existed
const SAVE_DELAY_MS = 500;

let snap: Snapshot = { state: EMPTY_STATE, mode: "loading", user: null, saveStatus: "idle", loadFailed: false, guestPending: null };
const SERVER_SNAPSHOT = snap;
const listeners = new Set<() => void>();
const emit = (patch: Partial<Snapshot>) => {
  snap = { ...snap, ...patch };
  listeners.forEach((l) => l());
};

// ---- guest storage (every access wrapped: private windows / blocked storage) ----

function freshState(): AppState {
  const p = newProfile(DEFAULT_PROFILE_NAME);
  return { version: 2, profiles: [p], activeId: p.id };
}

let guestMemory: AppState | null = null;

/** Fix old shapes inside a profile, and make sure no profile keeps the placeholder id. */
function normalize(s: AppState): AppState {
  const profiles = s.profiles.map((p) => {
    const old = p.filters as Filters & { playerCount?: number };
    let filters = p.filters ?? {};
    if (old && typeof old.playerCount === "number") {
      const { playerCount, ...rest } = old;
      filters = { ...rest, minPlayers: playerCount, maxPlayers: playerCount };
    }
    return { ...newProfile(p.name || DEFAULT_PROFILE_NAME, p.id), ...p, filters, survey: { ...p.survey, likesMost: p.survey?.likesMost ?? [] } };
  });
  const ids = new Map(profiles.map((p) => [p.id, p.id === PLACEHOLDER_ID ? randomId() : p.id]));
  return {
    version: 2,
    profiles: profiles.map((p) => ({ ...p, id: ids.get(p.id)! })),
    activeId: ids.get(s.activeId) ?? ids.get(profiles[0]!.id)!,
  };
}

function readGuest(): AppState {
  try {
    const raw = window.localStorage.getItem(GUEST_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AppState;
      if (parsed?.version === 2 && Array.isArray(parsed.profiles) && parsed.profiles.length > 0) return normalize(parsed);
    }
    const rawV1 = window.localStorage.getItem(GUEST_KEY_V1);
    if (rawV1) {
      const v1 = JSON.parse(rawV1);
      if (v1?.version === 1 && Array.isArray(v1.likes)) {
        const migrated = normalize(migrateV1(v1));
        writeGuest(migrated);
        window.localStorage.removeItem(GUEST_KEY_V1);
        return migrated;
      }
    }
  } catch {
    // fall through
  }
  return (guestMemory ??= freshState());
}

function writeGuest(state: AppState) {
  guestMemory = state;
  try {
    window.localStorage.setItem(GUEST_KEY, JSON.stringify(state));
  } catch {
    // keep the in-memory copy for this page view
  }
}

function clearGuest() {
  guestMemory = null;
  try {
    window.localStorage.removeItem(GUEST_KEY);
    window.localStorage.removeItem(GUEST_KEY_V1);
  } catch {
    // ignore
  }
}

// ---- account saving ----

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let dirty = false;

async function saveNow(keepalive = false) {
  if (snap.mode !== "account" || snap.loadFailed) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  dirty = false;
  emit({ saveStatus: "saving" });
  try {
    const res = await fetch("/api/me/state", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(toSaveBody(snap.state)),
      keepalive,
    });
    if (res.status === 401) return emit({ saveStatus: "signed-out" });
    emit({ saveStatus: res.ok ? (dirty ? "saving" : "saved") : "error" });
  } catch {
    emit({ saveStatus: "error" });
  }
}

function scheduleSave() {
  dirty = true;
  if (saveTimer) clearTimeout(saveTimer);
  emit({ saveStatus: "saving" });
  saveTimer = setTimeout(() => void saveNow(), SAVE_DELAY_MS);
}

// ---- init (once per page load) ----

let initStarted = false;
// Changes made while the state is still loading. Applied on top of the loaded state, then saved;
// otherwise the loaded state would silently overwrite them (seen on the live site, 2026-11-28).
let queued: ((s: AppState) => AppState)[] = [];

function finishLoad(patch: Partial<Snapshot> & { state: AppState; mode: Mode }) {
  const pending = queued;
  queued = [];
  const state = pending.reduce((s, fn) => fn(s), patch.state);
  emit({ ...patch, state });
  if (pending.length === 0) return;
  if (patch.mode === "guest") writeGuest(state);
  else if (patch.mode === "account" && !patch.loadFailed) scheduleSave();
}

async function init() {
  if (initStarted) return;
  initStarted = true;
  window.addEventListener("storage", (e) => {
    if ((e.key === GUEST_KEY || e.key === null) && snap.mode === "guest") emit({ state: readGuest() });
  });
  window.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && dirty) void saveNow(true);
  });

  let user: Snapshot["user"] = null;
  try {
    const me = (await (await fetch("/api/me", { cache: "no-store" })).json()) as { user: Snapshot["user"] };
    user = me.user;
  } catch {
    // auth unreachable: continue as guest
  }
  if (!user) return finishLoad({ mode: "guest", state: readGuest() });

  const guest = readGuest();
  const guestPending = guest.profiles.some((p) => p.likes.length > 0) ? guest : null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch("/api/me/state", { cache: "no-store" });
      if (res.ok) {
        const { state } = (await res.json()) as { state: AppState };
        return finishLoad({ mode: "account", user, state: normalize(state), guestPending });
      }
    } catch {
      // retry once
    }
  }
  finishLoad({ mode: "account", user, loadFailed: true, guestPending, state: snap.state });
}

// ---- public API ----

/** Change the whole state (all profiles). */
export function updateRoot(fn: (s: AppState) => AppState) {
  if (snap.mode === "loading") queued.push(fn);
  const next = fn(snap.state);
  emit({ state: next });
  if (snap.mode === "guest") writeGuest(next);
  else if (snap.mode === "account") scheduleSave();
}

/** Change the open profile only. */
export function updateState(fn: (p: Profile) => Profile) {
  updateRoot((s) => {
    const id = activeProfile(s).id;
    return { ...s, profiles: s.profiles.map((p) => (p.id === id ? fn(p) : p)) };
  });
}

function subscribe(l: () => void) {
  listeners.add(l);
  void init();
  return () => listeners.delete(l);
}

function useSnapshot(): Snapshot {
  return useSyncExternalStore(subscribe, () => snap, () => SERVER_SNAPSHOT);
}

/** [open profile, update it, loaded] — same shape for guests and accounts. */
export function useAppState(): [Profile, (fn: (p: Profile) => Profile) => void, boolean] {
  const s = useSnapshot();
  return [activeProfile(s.state), updateState, s.mode !== "loading"];
}

/** The profile list and actions on it. */
export function useProfiles() {
  const s = useSnapshot();
  const { profiles } = s.state;
  return {
    profiles,
    activeId: activeProfile(s.state).id,
    canCreate: profiles.length < MAX_PROFILES,
    switchTo: (id: string) => updateRoot((st) => (st.profiles.some((p) => p.id === id) ? { ...st, activeId: id } : st)),
    /** New empty profile, opened at once. Returns its id, or null at the limit. */
    create: (name?: string): string | null => {
      if (snap.state.profiles.length >= MAX_PROFILES) return null;
      const p = newProfile(name?.trim() || nextProfileName(snap.state));
      updateRoot((st) => ({ ...st, profiles: [...st.profiles, p], activeId: p.id }));
      return p.id;
    },
    rename: (id: string, name: string) => {
      const n = name.trim();
      if (!n) return;
      updateRoot((st) => ({ ...st, profiles: st.profiles.map((p) => (p.id === id ? { ...p, name: n } : p)) }));
    },
    /** Delete a profile (never the last one). */
    remove: (id: string) =>
      updateRoot((st) => {
        if (st.profiles.length <= 1) return st;
        const profiles = st.profiles.filter((p) => p.id !== id);
        return { ...st, profiles, activeId: st.activeId === id ? profiles[0]!.id : st.activeId };
      }),
  };
}

/** Account info for the header and the account page. */
export function useAccount() {
  const s = useSnapshot();
  return {
    mode: s.mode,
    user: s.user,
    saveStatus: s.saveStatus,
    loadFailed: s.loadFailed,
    guestPending: s.guestPending,
    retrySave: () => void saveNow(),
    importGuest: () => {
      if (!s.guestPending) return;
      emit({ state: mergeGuestIntoAccount(snap.state, s.guestPending), guestPending: null });
      clearGuest();
      void saveNow();
    },
    discardGuest: () => {
      clearGuest();
      emit({ guestPending: null });
    },
  };
}

// ---- survey helpers ----

/** Two complexity items are averaged (rounded) into the one complexity target the engine uses. */
export function toEngineSurvey(s: SurveyState): SurveyAnswers {
  const cx = [s.complexity, s.rulebook].filter((v): v is Likert => v !== undefined);
  const complexity = cx.length ? (Math.round(cx.reduce((a, b) => a + b, 0) / cx.length) as Likert) : undefined;
  return { coop: s.coop, luckTolerance: s.luckTolerance, complexity, social: s.social, playtime: s.playtime, groupSize: s.groupSize };
}

/** Sensible filter defaults from the survey: group size -> players, session length -> playtime range. */
export function filtersFromSurvey(s: SurveyState): Filters {
  const byPlaytime: Record<PlaytimePref, { minPlaytime?: number; maxPlaytime?: number }> = {
    short: { maxPlaytime: 30 },
    medium: { maxPlaytime: 60 },
    long: { minPlaytime: 60, maxPlaytime: 120 },
    epic: { minPlaytime: 120 },
  };
  return { minPlayers: s.groupSize, maxPlayers: s.groupSize, ...(s.playtime ? byPlaytime[s.playtime] : {}) };
}
