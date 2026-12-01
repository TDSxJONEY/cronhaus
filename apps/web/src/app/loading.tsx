/**
 * Route loading state.
 *
 * Every page reads live data from the API, so a slow first byte is a legitimate
 * state, not something to disguise as an empty table. Skeleton shapes mirror the
 * panel layout the page will render, so the transition does not jump.
 */

export default function Loading() {
  return (
    <section className="space-y-6" aria-busy="true" aria-live="polite">
      <div className="space-y-3">
        <div className="h-3 w-28 rounded bg-white/5" />
        <div className="h-7 w-52 rounded bg-white/5" />
        <div className="h-4 w-80 rounded bg-white/[0.035]" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((slot) => (
          <div key={slot} className="h-28 rounded-lg bg-surface shadow-panel" />
        ))}
      </div>
      <div className="h-80 rounded-lg bg-surface shadow-panel" />
      <span className="sr-only">Loading the current queue state from the API.</span>
    </section>
  );
}