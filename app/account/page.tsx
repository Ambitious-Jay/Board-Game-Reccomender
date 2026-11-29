"use client";
import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { deleteAccountAction, signOutAction } from "@/app/auth/actions";
import { updateRoot, useAccount, useAppState, useProfiles } from "@/lib/client/appStore";

export default function AccountPage() {
  const [, , loaded] = useAppState();
  const { profiles, activeId, switchTo } = useProfiles();
  const { mode, user, loadFailed, guestPending, importGuest, discardGuest } = useAccount();
  const [signingOut, setSigningOut] = useState(false);
  const [delResult, delAction, deleting] = useActionState(deleteAccountAction, null);

  useEffect(() => {
    if (delResult?.ok) window.location.assign("/?deleted=1");
  }, [delResult]);

  if (!loaded) return <p className="text-stone-500">Loading…</p>;

  if (mode !== "account") {
    return (
      <div className="mx-auto max-w-md rounded-lg border border-stone-200 bg-white p-8 text-center">
        <h1 className="text-xl font-semibold">Your account</h1>
        <p className="mt-2 text-stone-600">Sign in to save your ranked games and survey answers.</p>
        <div className="mt-6 flex justify-center gap-3">
          <Link href="/sign-in" className="rounded-lg bg-accent px-5 py-2.5 font-medium text-white hover:bg-accent-dark">
            Sign in
          </Link>
          <Link href="/sign-up" className="rounded-lg border border-stone-300 px-5 py-2.5 hover:bg-stone-100">
            Create account
          </Link>
        </div>
      </div>
    );
  }

  const signOut = async () => {
    setSigningOut(true);
    const r = await signOutAction();
    if (r.ok) window.location.assign("/");
    else setSigningOut(false);
  };

  const section = "rounded-lg border border-stone-200 bg-white p-5 shadow-sm";
  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Your account</h1>
          <p className="mt-1 text-stone-600">Signed in as {user?.email}</p>
        </div>
        <button
          onClick={signOut}
          disabled={signingOut}
          className="rounded-lg border border-stone-300 px-4 py-2 text-sm hover:bg-stone-100 disabled:opacity-60"
        >
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
      </div>

      {loadFailed && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
          We could not load your saved data, so changes are not being saved. Reload the page in a moment.
        </p>
      )}

      {guestPending && (
        <section className="rounded-lg border border-accent/40 bg-emerald-50 p-5">
          <h2 className="font-medium">This browser has a guest list</h2>
          <ul className="mt-1 text-sm text-stone-700">
            {guestPending.profiles
              .filter((p) => p.likes.length > 0)
              .map((p) => (
                <li key={p.id}>
                  <span className="font-medium">{p.name}:</span> {p.likes.map((g, i) => `#${i + 1} ${g.name}`).join(", ")}
                </li>
              ))}
          </ul>
          <p className="mt-2 text-sm text-stone-600">
            Import adds each guest list as a new profile in your account (up to 10 profiles). Your existing profiles do
            not change.
          </p>
          <div className="mt-4 flex gap-3">
            <button onClick={importGuest} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-dark">
              Import into my account
            </button>
            <button onClick={discardGuest} className="rounded-lg border border-stone-300 px-4 py-2 text-sm hover:bg-stone-100">
              Discard the guest list
            </button>
          </div>
        </section>
      )}

      <section className={section}>
        <h2 className="font-medium">Your profiles ({profiles.length})</h2>
        <p className="mt-1 text-sm text-stone-500">
          Each profile has its own games, survey, filters, and &ldquo;not interested&rdquo; list. Use the profile bar on
          the list, survey, and results pages to switch, add, rename, or delete profiles.
        </p>
        <ul className="mt-4 space-y-4">
          {profiles.map((p) => (
            <li key={p.id} className="rounded-md border border-stone-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-medium">
                  {p.name} {p.id === activeId && <span className="ml-1 text-xs font-normal text-accent">(open)</span>}
                </h3>
                <div className="flex gap-3 text-sm">
                  <Link href="/build" onClick={() => switchTo(p.id)} className="text-accent underline">
                    Edit list
                  </Link>
                  <Link href="/survey" onClick={() => switchTo(p.id)} className="text-accent underline">
                    {p.surveyDone ? "Edit survey" : "Take survey"}
                  </Link>
                  <Link href="/results" onClick={() => switchTo(p.id)} className="text-accent underline">
                    Results
                  </Link>
                </div>
              </div>
              {p.likes.length === 0 ? (
                <p className="mt-2 text-sm text-stone-500">No games yet.</p>
              ) : (
                <ol className="mt-2 space-y-0.5 text-sm">
                  {p.likes.map((g, i) => (
                    <li key={g.id}>
                      <span className="text-stone-400">#{i + 1}</span> {g.name}
                      {g.year !== null && <span className="text-stone-500"> ({g.year})</span>}
                      {g.whyTags.length > 0 && <span className="text-stone-500"> — {g.whyTags.join(", ")}</span>}
                    </li>
                  ))}
                </ol>
              )}
              <p className="mt-2 text-sm text-stone-500">
                Survey: {p.surveyDone ? "answered" : "not answered"} · &ldquo;Not interested&rdquo;:{" "}
                {p.dismissed.length} game{p.dismissed.length === 1 ? "" : "s"}
                {p.dismissed.length > 0 && (
                  <>
                    {" "}
                    <button
                      onClick={() =>
                        updateRoot((st) => ({ ...st, profiles: st.profiles.map((q) => (q.id === p.id ? { ...q, dismissed: [] } : q)) }))
                      }
                      className="text-accent underline"
                    >
                      clear
                    </button>
                  </>
                )}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-lg border border-red-200 bg-white p-5">
        <h2 className="font-medium text-red-800">Delete account</h2>
        <p className="mt-2 text-sm text-stone-600">
          This permanently deletes your account and all of your profiles: their games, survey answers, and &ldquo;not interested&rdquo; lists.
          It cannot be undone.
        </p>
        <form action={delAction} className="mt-4 flex flex-wrap items-center gap-3">
          <label className="text-sm text-stone-700">
            Type <span className="font-mono font-semibold">DELETE</span> to confirm:{" "}
            <input name="confirm" autoComplete="off" className="ml-1 rounded-md border border-stone-300 px-3 py-1.5" />
          </label>
          <button
            type="submit"
            disabled={deleting || delResult?.ok}
            className="rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-60"
          >
            {deleting || delResult?.ok ? "Deleting…" : "Delete my account"}
          </button>
        </form>
        {delResult && !delResult.ok && (
          <p role="alert" className="mt-3 text-sm text-red-800">
            {delResult.error}
          </p>
        )}
      </section>
    </div>
  );
}
