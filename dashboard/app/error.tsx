"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main>
      <h1>Guest reviews</h1>
      <div className="card" role="alert">
        <p>The reviews couldn&apos;t be loaded. This is usually temporary, for example while an update is being saved.</p>
        <button type="button" onClick={reset}>Try again</button>
      </div>
    </main>
  );
}
