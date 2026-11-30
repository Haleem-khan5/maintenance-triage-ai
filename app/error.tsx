"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <>
      <h1>The queue could not be loaded</h1>
      <p>The database may be unreachable. Nothing was changed.</p>
      <button onClick={reset}>Try again</button>
    </>
  );
}
