export default function Home() {
  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Every job runs with proof, or lands in the dead-letter queue.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Active jobs", value: "—", hint: "enabled schedules" },
          { label: "Runs (24h)", value: "—", hint: "attempts recorded" },
          { label: "Success rate", value: "—", hint: "succeeded / terminal" },
          { label: "Dead letter", value: "—", hint: "awaiting replay" },
        ].map((card) => (
          <div key={card.label} className="rounded-lg border border-hairline bg-panel p-4">
            <div className="text-xs uppercase tracking-wide text-ink-muted">{card.label}</div>
            <div className="mt-2 font-mono text-2xl text-ink">{card.value}</div>
            <div className="mt-1 text-xs text-ink-muted">{card.hint}</div>
          </div>
        ))}
      </div>
      <p className="text-sm text-ink-muted">
        Dashboard data arrives with the jobs table — the API contract is live and the
        operators&rsquo; first screen is the one that has to be right.
      </p>
    </section>
  );
}