"use client";
// Weekly trend charts, drawn as SVG at the card's real width so text never scales.

import { useEffect, useRef, useState } from "react";

export type Week = { week: string; count: number; average: number | null; positive: number; negative: number };

const HEIGHT = 220;
const PAD = { top: 16, right: 40, bottom: 26, left: 30 };
const plotHeight = HEIGHT - PAD.top - PAD.bottom;

const day = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });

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

function niceMax(value: number) {
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500].find((s) => value <= s * 4) ?? 1000;
  return { step, max: Math.max(step, Math.ceil(value / step) * step) };
}

export function TrendChart({ weeks, kind }: { weeks: Week[]; kind: "average" | "mood" }) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const scale = kind === "average" ? { step: 2, max: 10 } : niceMax(Math.max(...weeks.map((w) => w.count), 1));
  const plotWidth = Math.max(0, width - PAD.left - PAD.right);
  const band = plotWidth / weeks.length;
  const x = (i: number) => PAD.left + band * (i + 0.5);
  const y = (v: number) => PAD.top + plotHeight * (1 - v / scale.max);
  const every = Math.max(1, Math.ceil(56 / (band || 1)));
  const ticks = Array.from({ length: scale.max / scale.step + 1 }, (_, i) => i * scale.step);
  const rated = weeks.flatMap((w, i) => (w.average === null ? [] : [{ i, value: w.average }]));
  const last = rated.at(-1);
  const hovered = active === null ? null : weeks[active];

  return (
    <div className="chart" ref={ref} onPointerLeave={() => setActive(null)}>
      {width > 0 && (
        <svg width={width} height={HEIGHT} role="group"
          aria-label={kind === "average" ? "Average rating by week" : "Positive and negative reviews by week"}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} className={t ? "grid" : "axis"} />
              <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end">{t}</text>
            </g>
          ))}
          {weeks.map((w, i) => ((weeks.length - 1 - i) % every === 0
            ? <text key={w.week} x={x(i)} y={HEIGHT - 6} textAnchor="middle">{day(w.week)}</text> : null))}

          {kind === "average" ? (
            <>
              {active !== null && <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={y(0)} className="crosshair" />}
              {/* A week without reviews breaks the line instead of pretending to know the rating. */}
              <path className="line" d={rated.map((p, n) =>
                `${n && rated[n - 1].i === p.i - 1 ? "L" : "M"}${x(p.i)},${y(p.value)}`).join("")} />
              {rated.map((p) => (
                <circle key={p.i} cx={x(p.i)} cy={y(p.value)} r={p.i === active || p === last ? 5 : 4} className="dot" />
              ))}
              {last && <text x={x(last.i) + 10} y={y(last.value) + 4} className="value">{last.value.toFixed(1)}</text>}
            </>
          ) : weeks.map((w, i) => {
            const bar = Math.min(24, Math.max(4, band * 0.6));
            const split = y(w.negative);
            const top = y(w.count);
            const gap = w.negative && w.positive ? 2 : 0;
            return (
              <g key={w.week} className={active === i ? "bar on" : "bar"}>
                {w.negative > 0 && <path className="negative" d={column(x(i), bar, split, y(0), !w.positive)} />}
                {w.positive > 0 && <path className="positive" d={column(x(i), bar, top, split - gap, true)} />}
              </g>
            );
          })}

          {weeks.map((w, i) => (
            <rect key={w.week} x={PAD.left + band * i} y={PAD.top} width={band} height={plotHeight} fill="transparent"
              tabIndex={0} role="img" onPointerEnter={() => setActive(i)} onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              aria-label={`Week of ${day(w.week)}: ${w.count
                ? `average ${w.average!.toFixed(1)}, ${w.positive} positive, ${w.negative} negative` : "no reviews"}`} />
          ))}
        </svg>
      )}
      {hovered && active !== null && (
        <div className="tooltip" style={{ left: Math.min(Math.max(x(active), 90), width - 90) }}>
          <span>Week of {day(hovered.week)}</span>
          {hovered.count === 0 ? <strong>No reviews</strong> : kind === "average" ? (
            <div><strong>{hovered.average!.toFixed(1)}</strong> from {hovered.count} review{hovered.count > 1 ? "s" : ""}</div>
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
          <thead><tr><th>Week of</th><th>Average</th><th>Positive</th><th>Negative</th></tr></thead>
          <tbody>
            {weeks.map((w) => (
              <tr key={w.week}>
                <td>{day(w.week)}</td><td>{w.average?.toFixed(1) ?? "–"}</td><td>{w.positive}</td><td>{w.negative}</td>
              </tr>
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
