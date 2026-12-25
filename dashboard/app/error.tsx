"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="card empty" role="alert">
      <h1>The reviews couldn&apos;t be loaded</h1>
      <p>This is usually temporary, for example while an update is being saved.</p>
      <button type="button" className="button" onClick={reset}>Try again</button>
    </div>
  );
}
