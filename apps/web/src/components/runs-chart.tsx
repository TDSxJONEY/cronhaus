/**
 * Runs per hour, as stacked bars.
 *
 * Plain SVG rather than a charting library: three series and one axis do not
 * justify a dependency that would own the layout.
 *
 * Position is by time, not by index. The previous chart drew one bar per
 * non-empty hour, evenly spaced, so a quiet six-hour gap looked like continuous
 * activity — the visual made a claim the data did not. Bars now sit at the hour
 * they belong to, gaps are gaps, and a screen-reader table carries the same
 * numbers for anyone who cannot use the shape.
 */

import type { Stats } from "../lib/api.js";
import { formatTimestamp } from "../lib/format.js";

const WIDTH = 680;
const HEIGHT = 160;
const HOURS = 24;
const HOUR_MS = 3_600_000;

export function RunsChart({
  buckets,
  now,
}: {
  buckets: Stats["buckets"];
  now: Date;
}) {
  const start = now.getTime() - HOURS * HOUR_MS;
  const slotWidth = (WIDTH - 40) / HOURS;
  const barWidth = Math.max(2, Math.floor(slotWidth) - 2);
  const max = Math.max(1, ...buckets.map((bucket) => bucket.succeeded + bucket.dead + bucket.inFlight));

  const points = buckets.map((bucket) => {
    const hour = Date.parse(bucket.hour);
    const offset = Math.min(HOURS - 1, Math.max(0, (hour - start) / HOUR_MS));
    return { ...bucket, x: 20 + offset * slotWidth };
  });

  return (
    <div className="rounded-lg border border-hairline bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xs font-medium uppercase tracking-wide text-ink-muted">Runs per hour</h2>
        <div className="flex gap-3 text-xs text-ink-muted">
          <span className="text-ok">■ succeeded</span>
          <span className="text-bad">■ dead</span>
          <span className="text-warn">■ in flight</span>
        </div>
      </div>

      {buckets.length === 0 ? (
        <p className="mt-3 text-sm text-ink-muted">No runs recorded in the last 24 hours.</p>
      ) : (
        <>
          <svg
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            className="mt-3 w-full"
            role="img"
            aria-label="Runs per hour over the last 24 hours. A data table follows."
          >
            {points.map((bucket) => {
              const total = bucket.succeeded + bucket.dead + bucket.inFlight;
              const scale = (HEIGHT - 30) / max;
              let y = HEIGHT - 20;
              const segments = [
                { value: bucket.succeeded, fill: "var(--color-ok)" },
                { value: bucket.dead, fill: "var(--color-bad)" },
                { value: bucket.inFlight, fill: "var(--color-warn)" },
              ];
              return (
                <g key={bucket.hour}>
                  {segments.map((segment) => {
                    if (segment.value === 0) return null;
                    const segmentHeight = segment.value * scale;
                    y -= segmentHeight;
                    return (
                      <rect
                        key={segment.fill}
                        x={bucket.x}
                        y={y}
                        width={barWidth}
                        height={segmentHeight}
                        fill={segment.fill}
                        rx={1}
                      />
                    );
                  })}
                  <title>{`${formatTimestamp(bucket.hour)} — ${total} run${total === 1 ? "" : "s"}`}</title>
                </g>
              );
            })}
            <text x={20} y={HEIGHT - 4} className="fill-ink-muted text-[10px]">
              24h ago
            </text>
            <text x={WIDTH - 20} y={HEIGHT - 4} textAnchor="end" className="fill-ink-muted text-[10px]">
              now
            </text>
          </svg>
          <table className="sr-only">
            <caption>Runs per hour over the last 24 hours</caption>
            <thead>
              <tr>
                <th scope="col">Hour</th>
                <th scope="col">Succeeded</th>
                <th scope="col">Dead</th>
                <th scope="col">In flight</th>
              </tr>
            </thead>
            <tbody>
              {buckets.map((bucket) => (
                <tr key={bucket.hour}>
                  <th scope="row">{formatTimestamp(bucket.hour)}</th>
                  <td>{bucket.succeeded}</td>
                  <td>{bucket.dead}</td>
                  <td>{bucket.inFlight}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}