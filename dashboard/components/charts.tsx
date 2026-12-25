"use client";
// Weekly trend charts, drawn as SVG at the card's real width so text never scales.

import { useEffect, useRef, useState } from "react";
import { count, day } from "../lib/format";
import { NEGATIVE_BELOW } from "../lib/report";

export type Week = { week: string; count: number; average: number | null; positive: number; negative: number };

const PAD = { top: 16, right: 40, bottom: 28, left: 28 };

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

function niceTicks(value: number) {
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500].find((s) => value <= s * 4) ?? 1000;
  const max = Math.max(step, Math.ceil(value / step) * step);
  return Array.from({ length: max / step + 1 }, (_, i) => i * step);
}

export function TrendChart({ weeks, kind, compare, currentWeek, height = 260 }: {
  weeks: Week[]; kind: "average" | "mood"; currentWeek: string; height?: number;
  /** All properties together, drawn faintly behind the chosen property. */
  compare?: Week[] | null;
}) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const average = kind === "average";
  // Booking.com scores run from 1 to 10, so the rating axis does too, with a line at 7 where negative begins.
  const ticks = average ? [1, 4, NEGATIVE_BELOW, 10] : niceTicks(Math.max(...weeks.map((w) => w.count), 1));
  const [low, high] = [ticks[0], ticks.at(-1)!];
  const plotHeight = height - PAD.top - PAD.bottom;
  const plotWidth = Math.max(0, width - PAD.left - PAD.right);
  const band = plotWidth / weeks.length;
  const x = (i: number) => PAD.left + band * (i + 0.5);
  const y = (v: number) => PAD.top + plotHeight * (1 - (v - low) / (high - low));
  const every = Math.max(1, Math.ceil(58 / (band || 1)));
  const rated = weeks.flatMap((w, i) => (w.average === null ? [] : [{ i, value: w.average }]));
  const last = rated.at(-1);
  const hovered = active === null ? null : weeks[active];

  // A week without reviews breaks the line instead of pretending to know the rating.
  const runs = rated.reduce<{ i: number; value: number }[][]>((all, p) => {
    if (all.at(-1)?.at(-1)?.i === p.i - 1) all.at(-1)!.push(p);
    else all.push([p]);
    return all;
  }, []);
  const draw = (points: { i: number; value: number }[]) => points.map((p, n) => `${n ? "L" : "M"}${x(p.i)},${y(p.value)}`).join("");
  const unfinished = (p: { i: number }) => weeks[p.i].week === currentWeek;

  return (
    <div className="chart" ref={ref} style={{ minHeight: height }} onPointerLeave={() => setActive(null)}>
      {width > 0 && (
        <svg width={width} height={height} role="group" aria-label={average ? "Average rating by week" : "Positive and negative reviews by week"}>
          {average && <rect className="below" x={PAD.left} width={plotWidth} y={y(NEGATIVE_BELOW)} height={y(low) - y(NEGATIVE_BELOW)} />}
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)}
                className={average && t === NEGATIVE_BELOW ? "threshold" : t === low ? "axis" : "gridline"} />
              <text x={PAD.left - 10} y={y(t) + 4} textAnchor="end">{t}</text>
            </g>
          ))}
          {average && <text x={PAD.left + 8} y={y(low) - 8}>Below {NEGATIVE_BELOW} is negative</text>}
          {weeks.map((w, i) => ((weeks.length - 1 - i) % every === 0
            ? <text key={w.week} x={x(i)} y={height - 8} textAnchor="middle">{day(w.week)}</text> : null))}
          {active !== null && <rect className="hovered" x={PAD.left + band * active} width={band} y={PAD.top} height={plotHeight} />}

          {average ? (
            <>
              {compare && <path className="compare" d={compare.map((w, i) => (w.average === null ? ""
                : `${i && compare[i - 1].average !== null ? "L" : "M"}${x(i)},${y(w.average)}`)).join("")} />}
              {runs.map((points) => {
                // The current week is still filling up, so its part of the line is dashed.
                const solid = points.filter((p) => !unfinished(p));
                return (
                  <g key={points[0].i}>
                    <path className="line" d={draw(solid)} />
                    {solid.length > 0 && solid.length < points.length && <path className="line dashed" d={draw(points.slice(-2))} />}
                  </g>
                );
              })}
              {rated.map((p) => (
                <circle key={p.i} cx={x(p.i)} cy={y(p.value)} r={p.i === active || p === last ? 5 : 3.5} className={unfinished(p) ? "dot open" : "dot"} />
              ))}
              {last && <text x={x(last.i) + 11} y={y(last.value) + 5} className="value">{last.value.toFixed(1)}</text>}
            </>
          ) : weeks.map((w, i) => {
            const bar = Math.min(32, Math.max(4, band * 0.62));
            const split = y(w.negative);
            const gap = w.negative && w.positive ? 2 : 0;
            return (
              <g key={w.week} className="bar">
                {w.negative > 0 && <path className="negative" d={column(x(i), bar, split, y(0), !w.positive)} />}
                {w.positive > 0 && <path className="positive" d={column(x(i), bar, y(w.count), split - gap, true)} />}
              </g>
            );
          })}

          {weeks.map((w, i) => (
            <rect key={w.week} x={PAD.left + band * i} y={PAD.top} width={band} height={plotHeight} fill="transparent"
              tabIndex={0} role="img" onPointerEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}
              aria-label={`Week of ${day(w.week)}: ${w.count
                ? `average ${w.average!.toFixed(1)}, ${w.positive} positive, ${w.negative} negative` : "no reviews"}`} />
          ))}
        </svg>
      )}
      {hovered && active !== null && (
        <div className="tooltip" style={{ left: Math.min(Math.max(x(active), 95), width - 95) }}>
          <p>Week of {day(hovered.week)}{hovered.week === currentWeek && ", so far"}</p>
          {hovered.count === 0 ? <strong>No reviews</strong> : average ? (
            <>
              <div><strong>{hovered.average!.toFixed(1)}</strong> from {count(hovered.count)}</div>
              {compare && compare[active].average !== null && <div>All properties {compare[active].average!.toFixed(1)}</div>}
            </>
          ) : (
            <>
              <div><i className="key positive" /><strong>{hovered.positive}</strong> positive</div>
              <div><i className="key negative" /><strong>{hovered.negative}</strong> negative</div>
            </>
          )}
        </div>
      )}
      <details>
        <summary>View as table</summary>
        <table>
          <thead><tr><th scope="col">Week of</th><th scope="col">Average</th><th scope="col">Positive</th><th scope="col">Negative</th></tr></thead>
          <tbody>
            {weeks.map((w) => (
              <tr key={w.week}><td>{day(w.week)}</td><td>{w.average?.toFixed(1) ?? "–"}</td><td>{w.positive}</td><td>{w.negative}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

/** A bar with a square base, rounded at the top only where the stack ends. */
function column(centre: number, width: number, top: number, bottom: number, rounded: boolean) {
  const left = centre - width / 2;
  const r = rounded ? Math.min(4, width / 2, Math.max(0, bottom - top)) : 0;
  return `M${left},${bottom}V${top + r}q0,${-r} ${r},${-r}h${width - 2 * r}q${r},0 ${r},${r}V${bottom}Z`;
}
