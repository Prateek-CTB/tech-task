// Small building blocks shared by the screens: cards, the 1-10 score scale, change badges and sparklines.

import {
  ArrowDownRight, ArrowUpDown, ArrowUpRight, Bath, BedDouble, Bug, CookingPot, Fan, KeyRound, LockOpen, MapPin, Minus,
  PackageX, Plug, ShieldAlert, ShowerHead, SoapDispenserDroplet, Sparkles, Tag, TriangleAlert, Users, Volume2, Wallet, Wifi,
  type LucideIcon, RefreshCw,
} from "lucide-react";
import type { ReactNode } from "react";
import type { Data } from "../lib/db";
import { clip, dataProblems, day, moment, quoted } from "../lib/format";
import { alert, NEGATIVE_BELOW, PROPERTIES, type Quote as QuoteData, type Review } from "../lib/report";

export function PageHead({ title, children, note }: { title: string; note: ReactNode; children?: ReactNode }) {
  return (
    <div className="head">
      <div><h1>{title}</h1><p>{note}</p></div>
      {children && <div className="controls">{children}</div>}
    </div>
  );
}

/** A card is a part of the section above it, or with `top` a section of the page itself. */
export function Card({ title, top = false, note, action, className = "", children }: {
  title?: string; top?: boolean; note?: ReactNode; action?: ReactNode; className?: string; children: ReactNode;
}) {
  // A table that scrolls sideways must also be reachable by keyboard.
  const scrolls = className.includes("scroll") && { tabIndex: 0, "aria-label": title };
  return (
    <section className={`card ${className}`} {...scrolls}>
      {title && (
        <header>
          <div>{top ? <h2 className="h3">{title}</h2> : <h3>{title}</h3>}{note && <p className="note">{note}</p>}</div>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="notice" role="status">
      <TriangleAlert size={18} aria-hidden /><div><strong>{title}</strong>{children}</div>
    </div>
  );
}

const side = (score: number) => (score < NEGATIVE_BELOW ? "negative" : "positive");
const along = (score: number) => `${((score - 1) / 9) * 100}%`;

/** Booking.com's 1-10 scale with a mark at 7, where negative begins. The number itself is always shown next to it. */
export function Scale({ value, labels = false }: { value: number | null; labels?: boolean }) {
  return (
    <div className={labels ? "scale labelled" : "scale"} aria-hidden>
      <div style={{ "--split": along(NEGATIVE_BELOW) } as React.CSSProperties}>
        {value !== null && <i className={side(value)} style={{ left: along(value) }} />}
      </div>
      {labels && <p><span>1</span><span style={{ left: along(NEGATIVE_BELOW) }}>{NEGATIVE_BELOW}</span><span>10</span></p>}
    </div>
  );
}

/** Colour is a judgement, so it is only used when there are enough reviews to support one. */
export function Change({ now, before, format, better = "up", sure }: {
  now: number | null; before: number | null; format: (difference: number) => string; better?: "up" | "down" | "neither"; sure: boolean;
}) {
  if (now === null || before === null) return null;
  const text = format(Math.abs(now - before));
  if (/^0(\.0)?\D*$/.test(text)) return <span className="change"><Minus size={14} aria-hidden />No change</span>;
  const up = now > before;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  const tone = !sure || better === "neither" ? "" : (better === "up") === up ? "positive" : "negative";
  return (
    <span className={`change ${tone}`}>
      <Icon size={14} aria-hidden /><span className="sr-only">{up ? "Up" : "Down"} </span>{text}
    </span>
  );
}

/** A small trend without axes. Weeks without reviews leave a gap. */
export function Spark({ values, kind }: { values: (number | null)[]; kind: "score" | "bars" | "share" }) {
  const width = 100 / values.length;
  const x = (i: number) => (i + 0.5) * width;
  const top = kind === "score" ? 10 : kind === "share" ? 1 : Math.max(1, ...values.map((v) => v ?? 0));
  const bottom = kind === "score" ? 1 : 0;
  const y = (v: number) => 30 - ((v - bottom) / (top - bottom)) * 28;
  if (kind === "bars") {
    return (
      <svg className="spark" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden>
        {values.map((v, i) => (
          <rect key={i} x={i * width + width * 0.18} width={width * 0.64} y={v ? y(v) : 29} height={v ? 31 - y(v) : 2} className={v ? "" : "none"} />
        ))}
      </svg>
    );
  }
  const points = values.flatMap((v, i) => (v === null ? [] : [{ i, v }]));
  return (
    <svg className={`spark ${kind}`} viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden>
      {kind === "share" && points.length > 1 && (
        <path className="fill" d={`${points.map((p, n) => `${n ? "L" : "M"}${x(p.i)},${y(p.v)}`).join("")}L${x(points.at(-1)!.i)},31L${x(points[0].i)},31Z`} />
      )}
      {kind === "score" && <line x1="0" x2="100" y1={y(NEGATIVE_BELOW)} y2={y(NEGATIVE_BELOW)} />}
      <path d={points.map((p, n) => `${n && points[n - 1].i === p.i - 1 ? "L" : "M"}${x(p.i)},${y(p.v)}${
        // A week with no neighbours would otherwise be an invisible single point.
        points[n - 1]?.i !== p.i - 1 && points[n + 1]?.i !== p.i + 1 ? "h0.01" : ""}`).join("")} />
    </svg>
  );
}

export function Split({ positive, negative }: { positive: number; negative: number }) {
  const total = positive + negative;
  if (!total) return <p className="note">No reviews in this period</p>;
  const share = Math.round((positive / total) * 100);
  return (
    <div className="split">
      <div aria-hidden>
        {positive > 0 && <i className="positive" style={{ flexGrow: positive }} />}
        {negative > 0 && <i className="negative" style={{ flexGrow: negative }} />}
      </div>
      <p><span><i className="key positive" />{share}% positive</span>
        <span><i className="key negative" />{100 - share}% negative</span></p>
    </div>
  );
}

const ICONS: Record<string, LucideIcon> = {
  Cleanliness: Sparkles, "Check-in": KeyRound, Staff: Users, Noise: Volume2, Facilities: Bath, Location: MapPin,
  "Room condition": BedDouble, "Value for money": Wallet, "Safety and security": ShieldAlert,
  Bathrooms: ShowerHead, "Air conditioning and heating": Fan, "Kitchen and meals": CookingPot, "Wi-Fi": Wifi,
  "Lifts and stairs": ArrowUpDown, "Towels and toiletries": SoapDispenserDroplet, "Lockers and power points": Plug,
  Pests: Bug, Theft: PackageX, "Personal safety": ShieldAlert, "Locks and privacy": LockOpen,
};

export function TopicIcon({ topic, size = 16 }: { topic: string; size?: number }) {
  const Icon = ICONS[topic] ?? Tag;
  return <Icon size={size} aria-hidden />;
}

export function Score({ value }: { value: number }) {
  return (
    <span className={`score ${side(value)}`}>
      {Number.isInteger(value) ? value : value.toFixed(1)}
      <span className="sr-only"> out of 10, {side(value)}</span>
    </span>
  );
}

export function Quote({ quote, showProperty = false }: { quote: QuoteData; showProperty?: boolean }) {
  return (
    <figure className="quote">
      <blockquote>{quoted(quote.text)}</blockquote>
      <figcaption>Scored {quote.score}{showProperty && ` · ${PROPERTIES[quote.property]}`} · {day(quote.date)}</figcaption>
    </figure>
  );
}

/** One complaint in a compact list. An urgent one shows what is wrong and the words that say so. */
export function CommentRow({ review: r }: { review: Review }) {
  const { problems, text } = alert(r);
  return (
    <li>
      <Score value={r.score} />
      <div>
        <p>{quoted(clip(text, 220))}</p>
        <p className="note">{problems.length > 0 && <><b>{problems.join(", ")}</b> · </>}{PROPERTIES[r.property]} · {day(r.date)}{r.translation && " · translated"}</p>
      </div>
    </li>
  );
}

export function NoData() {
  return (
    <Card className="empty">
      <h1>Guest reviews</h1>
      <p>No reviews have been collected yet. Ask whoever set this up to run the review collector.</p>
    </Card>
  );
}

/** Warns when reviews may be missing, with one line instead of four when nothing has been collected live yet. */
/** Says when figures may be incomplete, or online, when they were last synced. */
export function DataNote({ data: { updates, fixed } }: { data: Data }) {
  if (fixed) {
    const last = updates.map((u) => u.lastSuccess).filter((s) => s !== null).sort().at(-1);
    return <p className="synced"><RefreshCw size={15} aria-hidden />{last ? `Last synced with Booking.com ${moment(last)}, Sydney time` : "Reviews from Booking.com"}</p>;
  }
  const problems = dataProblems(updates, Date.now());
  if (!problems.length) return null;
  return (
    <Notice title="Some figures may be incomplete">
      {updates.some((u) => u.lastSuccess)
        ? <ul>{problems.map((p) => <li key={p.slug}>{p.text}</li>)}</ul>
        : <p>No property has had a complete live update yet, so some reviews may be missing.</p>}
    </Notice>
  );
}
