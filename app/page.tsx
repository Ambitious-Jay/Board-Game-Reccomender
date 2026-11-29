import Link from "next/link";

export default async function Home({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const { deleted } = await searchParams;
  return (
    <div className="mx-auto max-w-2xl py-12 text-center">
      {deleted === "1" && (
        <p role="status" className="mb-8 rounded-lg border border-stone-200 bg-white px-4 py-3 text-sm text-stone-700">
          Your account and all of its data were deleted.
        </p>
      )}
      <h1 className="text-4xl font-semibold tracking-tight">Find your next board game</h1>
      <p className="mt-4 text-lg text-stone-600">
        Rank 3 to 10 games you love, answer a short survey about what you enjoy, and get recommendations that each say
        why they were picked.
      </p>
      <div className="mt-10 flex flex-col items-center gap-4">
        <div className="flex gap-3">
          <Link
            href="/build"
            className="rounded-lg bg-accent px-6 py-3 text-base font-medium text-white shadow-sm hover:bg-accent-dark"
          >
            Continue as guest
          </Link>
          <Link href="/sign-in" className="rounded-lg border border-stone-300 bg-white px-6 py-3 text-base hover:bg-stone-100">
            Sign in / Create account
          </Link>
        </div>
        <p className="text-sm text-stone-500">
          Guest lists stay in this browser only. An account saves your list and survey so you can come back to them.
        </p>
      </div>
    </div>
  );
}
