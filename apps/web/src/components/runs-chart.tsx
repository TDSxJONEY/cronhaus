/**
 * Execution activity: runs per hour, stacked by outcome.
 *
 * Plain SVG rather than a charting library: three series and one axis do not
 * justify a dependency that would own the layout and pull a rendering engine
 * into a server component.
 *
 * Position is by time, not by index. The previous chart drew one bar per
 * non-empty hour, evenly spaced, so a quiet six-hour gap looked like continuous
 * activity — the visual made a claim the data did not. Bars now sit at the hour
 * they belong to, gaps are gaps, and a screen-reader table carries the same
 * numbers for anyone who cannot use the shape.
 */

import type { Stats } from "../lib/api.js";
import { formatTimestamp } from "../lib/format.js";

const WIDTH = 760;
const HEIGHT = 220;
const PAD = { top: 16, right: 14, bottom: 26, left: 44 };
const HOURS = 24;
const HOUR_MS = 3_600_000;

export function RunsChart({
  buckets,
  now,
}: {
  buckets: Stats["buckets"];
  now: Date;
}) {
  const plotWidth = WIDTH - PAD.left - PAD.right;
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const start = now.getTime() - HOURS * HOUR_MS;

  const totals = buckets.map((bucket) => ({
    ...bucket,
    total: bucket.succeeded + bucket.dead + bucket.inFlight,
  }));
  const max = Math.max(1, ...totals.map((bucket) => bucket.total));
  /* A sensible top gridline: above the data, but round enough to read. */
  const top = Math.ceil(max / 2) * 2;
  const mid = top / 2;
  const slot = plotWidth / HOURS;
  const barWidth = Math.max(3, Math.min(10, Math.floor(slot) - 3));

  const yFor = (value: number): number =>
    PAD.top + plotHeight - (value / top) * plotHeight;

  const grid = [0, mid, top];

  return (
    <div className="rounded-lg bg-surface shadow-panel">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline px-4 py-3">
        <div>
          <h2 className="text-xs font-medium uppercase tracking-[0.08em] text-ink-faint">
            Execution activity
          </h2>
          <p className="mt-1 text-xs text-ink-muted">
            Runs per hour over the last day, stacked by outcome.
          </p>
        </div>
        <div className="flex flex-wrap gap-3 text-xs text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-ok" />
            succeeded
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-bad" />
            dead
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-warn" />
            in flight
          </span>
        </div>
      </header>

      {buckets.length === 0 ? (
        <p className="px-4 py-10 text-sm text-ink-muted">No runs recorded in the last 24 hours.</p>
      ) : (
        <>
          <div className="px-3 pt-3">
            <svg
              viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
              className="h-[13rem] w-full"
              role="img"
              aria-label="Runs per hour over the last 24 hours. A data table follows."
            >
              {/* Gridlines behind the bars, so bars read against a scale. */}
              {grid.map((value) => (
                <g key={value}>
                  <line
                    x1={PAD.left}
                    x2={WIDTH - PAD.right}
                    y1={yFor(value)}
                    y2={yFor(value)}
                    stroke="var(--color-hairline)"
                    strokeWidth={1}
                  />
                  <text
                    x={PAD.left - 10}
                    y={yFor(value) + 3}
                    textAnchor="end"
                    className="num fill-ink-faint text-[9px]"
                  >
                    {value}
                  </text>
                </g>
              ))}

              {totals.map((bucket) => {
                const offset = Math.min(
                  HOURS - 1,
                  Math.max(0, (Date.parse(bucket.hour) - start) / HOUR_MS),
                );
                const x = PAD.left + offset * slot + (slot - barWidth) / 2;
                const segments = [
                  { value: bucket.succeeded, fill: "var(--color-ok)" },
                  { value: bucket.dead, fill: "var(--color-bad)" },
                  { value: bucket.inFlight, fill: "var(--color-warn)" },
                ];
                let cursor = PAD.top + plotHeight;
                return (
                  <g key={bucket.hour}>
                    {segments.map((segment) => {
                      if (segment.value === 0) return null;
                      const height = (segment.value / top) * plotHeight;
                      cursor -= height;
                      return (
                        <rect
                          key={segment.fill}
                          x={x}
                          y={cursor}
                          width={barWidth}
                          height={height}
                          rx={1.5}
                          fill={segment.fill}
                        />
                      );
                    })}
                    <title>{`${formatTimestamp(bucket.hour)} — ${bucket.total} run${
                      bucket.total === 1 ? "" : "s"
                    } (${bucket.succeeded} ok, ${bucket.dead} dead, ${bucket.inFlight} in flight)`}</title>
                  </g>
                );
              })}

              <text
                x={PAD.left}
                y={HEIGHT - 8}
                className="fill-ink-faint text-[10px]"
              >
                24h ago
              </text>
              <text
                x={WIDTH - PAD.right}
                y={HEIGHT - 8}
                textAnchor="end"
                className="fill-ink-faint text-[10px]"
              >
                now
              </text>
            </svg>
          </div>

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