// Wording and links shared by every screen.
import type { Update } from "./db";
import { PROPERTIES, type Filters } from "./report";

export const day = (date: string, year = false) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-AU",
  { day: "numeric", month: "short", timeZone: "UTC", ...(year && { year: "numeric" }) });

export const moment = (iso: string) => new Date(iso).toLocaleString("en-AU",
  { timeZone: "Australia/Sydney", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export const percent = (share: number) => `${Math.round(share * 100)}%`;
export const points = (share: number) => count(Math.round(share * 100), "pt");
export const count = (n: number, noun = "review") => `${n.toLocaleString("en-AU")} ${noun}${n === 1 ? "" : "s"}`;
/** With fewer comments than this, "1 of 2" is more honest than "50%". */
const ENOUGH_FOR_SHARE = 5;
export const shareOf = (n: number, total: number) => (total >= ENOUGH_FOR_SHARE ? percent(n / total) : total ? `${n} of ${total}` : "–");
/** Shortens a comment at the end of a word. */
export const clip = (text: string, most: number) =>
  (text.length <= most ? text : `${text.slice(0, most).replace(/[\s,.;:!-]+\S*$/, "")}…`);
/** Puts a comment in quotation marks, and any inside it in single ones. */
export const quoted = (text: string) => `“${text.replace(/[“”"]/g, "'")}”`;
export const rating = (value: number | null) => value?.toFixed(1) ?? "–";
export const period = (f: { from: string; to: string }) => `${day(f.from, f.from.slice(0, 4) !== f.to.slice(0, 4))} – ${day(f.to, true)}`;

/** A link that keeps the current dates and property, plus any changes. */
export function link(path: string, filters: Filters, changes: Record<string, string> = {}) {
  const current: Record<string, string> = {
    range: filters.range === "12" ? "" : filters.range, property: filters.property,
    ...(filters.range === "custom" && { from: filters.from, to: filters.to }), ...changes,
  };
  const query = new URLSearchParams(Object.entries(current).filter(([, v]) => v)).toString();
  return query ? `${path}?${query}` : path;
}

const STALE_DAYS = 3;

/** One sentence for each property whose reviews may be missing or out of date. */
export function dataProblems(updates: Update[], now: number): { slug: string; text: string }[] {
  return Object.entries(PROPERTIES).flatMap(([slug, name]) => {
    const update = updates.find((u) => u.property === slug);
    if (!update?.lastSuccess) {
      return [{ slug, text: `${name} hasn't had a complete update yet, so some of its reviews may be missing.` }];
    }
    const age = (now - Date.parse(update.lastSuccess)) / 86_400_000;
    return update.lastFailed || age > STALE_DAYS
      ? [{ slug, text: `${name} was last updated successfully on ${moment(update.lastSuccess)}. Newer reviews may be missing.` }]
      : [];
  });
}
