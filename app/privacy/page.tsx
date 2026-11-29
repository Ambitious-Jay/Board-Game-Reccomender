import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy · Board Game Recommender" };

const REPO_URL = "https://github.com/Ambitious-Jay/Board-Game-Reccomender";

export default function PrivacyPage() {
  const h2 = "mt-8 text-lg font-semibold";
  return (
    <article className="mx-auto max-w-2xl text-stone-700 [&_li]:mt-1 [&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-6">
      <h1 className="text-2xl font-semibold text-stone-900">Privacy</h1>
      <p>
        This site is a non-commercial class project, not a commercial service. This page says in plain language what
        it stores and why. It is not legal advice.
      </p>

      <h2 className={h2}>What we store</h2>
      <ul>
        <li>
          <strong>Guests:</strong> your game list, survey answers, filters, and &ldquo;not interested&rdquo; list are
          stored only in this browser (local storage). They are not sent to our database.
        </li>
        <li>
          <strong>Accounts:</strong> your email address and your password. The password is stored only as a hash by our
          sign-in provider. We also store your ranked games, the optional &ldquo;why&rdquo; tags, your survey answers,
          filters, and &ldquo;not interested&rdquo; list.
        </li>
        <li>
          <strong>Sign-in sessions:</strong> when you sign in, a cookie keeps you signed in. Our sign-in provider records
          the session with your IP address and browser type, and deletes it when you sign out or delete your account.
        </li>
        <li>
          <strong>Feedback buttons (optional):</strong> if you rate a recommendation, we store your answer together with
          the games on your list, your survey answers and filters, and the recommendations that were shown. We do not
          store your email or account with it, so it is anonymous. For the same reason, we cannot find or delete one
          person&rsquo;s feedback later.
        </li>
      </ul>
      <p>We do not ask for your name or any other personal details.</p>

      <h2 className={h2}>Why</h2>
      <p>
        Only to save your list and survey and to make recommendations for you. Your data is not sold, not shared with
        anyone else, and not used for advertising.
      </p>

      <h2 className={h2}>No AI services</h2>
      <p>Recommendations are computed by our own code. No AI or LLM service receives your data.</p>

      <h2 className={h2}>Services this site uses</h2>
      <ul>
        <li>Vercel hosts the site. Neon hosts the database and the sign-in service. They may keep standard server logs.</li>
        <li>
          Cover images load directly from BoardGameGeek&rsquo;s image servers, so those servers see your IP address when
          an image loads. We tell your browser not to send the address of the page you are on.
        </li>
      </ul>

      <h2 className={h2}>Your control</h2>
      <ul>
        <li>You can edit or remove your games, survey answers, and &ldquo;not interested&rdquo; list at any time.</li>
        <li>
          On the Account page you can delete your account. This permanently deletes the account and all of the data above.
        </li>
        <li>Guests can clear the data by clearing this site&rsquo;s storage in the browser.</li>
      </ul>

      <h2 className={h2}>Game data</h2>
      <p>
        Game information comes from BoardGameGeek, via a public Kaggle dataset (CC BY-SA 3.0) from January 2022. This
        project is not affiliated with BoardGameGeek.
      </p>

      <h2 className={h2}>Contact</h2>
      <p>
        Questions or requests: open an issue on the project&rsquo;s{" "}
        <a href={REPO_URL} className="text-accent underline" target="_blank" rel="noreferrer">
          GitHub page
        </a>
        .
      </p>
    </article>
  );
}
