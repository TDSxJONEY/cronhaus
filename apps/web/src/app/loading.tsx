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
      <div className="space-y-2">
        <div className="h-7 w-40 rounded-md bg-white/5" />
        <div className="h-4 w-72 rounded-md bg-white/5" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((slot) => (
          <div key={slot} className="h-24 rounded-lg border border-hairline bg-panel" />
        ))}
      </div>
      <div className="h-64 rounded-lg border border-hairline bg-panel" />
      <span className="sr-only">Loading the current queue state from the API.</span>
    </section>
  );
}