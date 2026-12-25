import Link from "next/link";
import { TrendChart } from "../components/charts";
import { FeedFilters, PeriodFilters } from "../components/filter-bar";
import { loadData, type Update } from "../lib/db";
import {
  addDays, buildReport, FEW_REVIEWS, NEGATIVE_BELOW, parseFilters, PROPERTIES, sydneyToday,
  type Filters, type Review, type Summary,
} from "../lib/report";

export const dynamic = "force-dynamic";

const STALE_DAYS = 3;

const day = (date: string, year = false) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-AU",
  { day: "numeric", month: "short", timeZone: "UTC", ...(year && { year: "numeric" }) });
const percent = (share: number) => `${Math.round(share * 100)}%`;
const reviews = (n: number) => `${n.toLocaleString("en-AU")} review${n === 1 ? "" : "s"}`;
const rating = (value: number | null) => value?.toFixed(1) ?? "–";

function href(filters: Filters, changes: Record<string, string>, hash = "") {
  const current: Record<string, string> = {
    range: filters.range, property: filters.property, topic: filters.topic,
    mood: filters.mood === "all" ? "" : filters.mood,
    ...(filters.range === "custom" && { from: filters.from, to: filters.to }), ...changes,
  };
  return `?${new URLSearchParams(Object.entries(current).filter(([, v]) => v))}${hash}`;
}

function Change({ now, before }: { now: Summary; before: Summary }) {
  if (now.average === null) return <p className="change">No reviews yet this week</p>;
  if (before.average === null) return <p className="change">No reviews last week to compare</p>;
  const diff = Math.round(now.average * 10) / 10 - Math.round(before.average * 10) / 10;
  const text = Math.abs(diff).toFixed(1);
  if (text === "0.0") return <p className="change">Same as last week ({rating(before.average)})</p>;
  // Colour is a judgement, so only use it when both weeks have enough reviews to support one.
  const sure = Math.min(now.count, before.count) >= FEW_REVIEWS;
  return (
    <p className="change">
      <b className={!sure ? undefined : diff > 0 ? "up" : "down"}>{diff > 0 ? "▲ Up" : "▼ Down"} {text}</b> from {rating(before.average)} last week
    </p>
  );
}

function Freshness({ updates, now }: { updates: Update[]; now: number }) {
  const bySlug = new Map(updates.map((u) => [u.property, u]));
  const problems = Object.entries(PROPERTIES).flatMap(([slug, name]) => {
    const u = bySlug.get(slug);
    if (!u?.lastSuccess) return [`${name} hasn't had a complete update yet, so some of its reviews may be missing.`];
    const age = (now - Date.parse(u.lastSuccess)) / 86_400_000;
    if (u.lastFailed || age > STALE_DAYS) {
      return [`${name} was last updated successfully on ${day(u.lastSuccess.slice(0, 10))}. Newer reviews may be missing.`];
    }
    return [];
  });
  if (!problems.length) return null;
  return (
    <div className="notice" role="status">
      <strong>⚠ Some figures may be incomplete</strong>
      <ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul>
    </div>
  );
}

function Topics({ title, note, data, kind, filters }: {
  title: string; note: string; kind: "complaint" | "praise"; filters: Filters;
  data: { total: number; unmatched: number; topics: { topic: string; count: number; share: number }[] };
}) {
  return (
    <section className="card">
      <h3>{title}</h3>
      <p className="note">{note}</p>
      {data.total === 0 ? <p className="empty">No written comments in this period.</p> : (
        <ul className={`topics ${kind}`}>
          {data.topics.map((t) => (
            <li key={t.topic}>
              <Link href={href(filters, { topic: t.topic, mood: kind === "complaint" ? "negative" : "" }, "#reviews")}
                title={`${t.topic}: ${t.count} of ${data.total}. Click to read them.`}>
                <span>{t.topic}</span>
                <span className="track"><i style={{ width: percent(t.share) }} /></span>
                <b>{percent(t.share)}</b>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {data.unmatched > 0 && (
        <p className="note">{data.unmatched} didn&apos;t fit a topic, for example because they aren&apos;t in English.</p>
      )}
    </section>
  );
}

function ReviewCard({ review: r }: { review: Review }) {
  const negative = r.score < NEGATIVE_BELOW;
  const details = [r.traveller, r.country, r.room, r.nights && `${r.nights} night${r.nights === 1 ? "" : "s"}`,
    r.stayMonth && `stayed ${r.stayMonth}`].filter(Boolean).join(" · ");
  const topics = [...new Set([...r.complaints, ...r.praise])];
  return (
    <li className="review">
      <div className={`score ${negative ? "negative" : "positive"}`}>
        <b>{Number.isInteger(r.score) ? r.score : r.score.toFixed(1)}</b>
        <span>{negative ? "Negative" : "Positive"}</span>
      </div>
      <div>
        <p className="where"><b>{PROPERTIES[r.property]}</b> · {day(r.date, true)}</p>
        {r.title && <h3>{r.title}</h3>}
        {r.liked && <p><b>Liked:</b> {r.liked}</p>}
        {r.disliked && <p><b>Disliked:</b> {r.disliked}</p>}
        {!r.liked && !r.disliked && <p className="empty">Score only, no comment.</p>}
        <p className="note">{details}</p>
        {topics.length > 0 && <p className="tags">{topics.map((t) => <span key={t}>{t}</span>)}</p>}
      </div>
    </li>
  );
}

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const data = loadData();
  if (!data || !data.reviews.length) {
    return (
      <main>
        <h1>Guest reviews</h1>
        <p className="card">No reviews have been collected yet. Ask whoever set this up to run the review collector.</p>
      </main>
    );
  }
  const today = sydneyToday();
  const filters = parseFilters(await searchParams, today);
  const r = buildReport(data.reviews, filters, today);
  const official = new Map(data.updates.map((u) => [u.property, u]));
  const top = r.complaints.topics[0];
  const place = filters.property ? PROPERTIES[filters.property] : "All properties";
  const latest = data.updates.map((u) => u.lastSuccess).filter((s) => s !== null).sort().at(-1);

  return (
    <main>
      <header>
        <h1>Guest reviews</h1>
        <p className="note">Booking.com reviews for Azzurro Hotels{latest && ` · Last updated ${new Date(latest).toLocaleString("en-AU",
          { timeZone: "Australia/Sydney", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} Sydney time`}</p>
      </header>
      <Freshness updates={data.updates} now={Date.now()} />

      {r.attention && (
        <Link className="attention" href={href(filters, { range: "4", property: r.attention.slug, mood: "negative", topic: "" }, "#reviews")}>
          <strong>{r.attention.name} has the lowest rating right now.</strong>{" "}
          It averaged {rating(r.attention.fourWeeks.average)} over the last 4 weeks, from {reviews(r.attention.fourWeeks.count)}.
          {r.attention.complaint && ` The most common complaint was ${r.attention.complaint.topic.toLowerCase()}, in ${
            r.attention.complaint.count} of ${r.attention.complaint.total} written negative reviews.`}
          <span> Read them →</span>
        </Link>
      )}

      <h2>This week <small>Mon {day(r.monday)} – Sun {day(addDays(r.monday, 6))}, so far</small></h2>
      <div className="tiles">
        {[{ slug: "", name: "All properties", thisWeek: r.thisWeek, lastWeek: r.lastWeek, fourWeeks: r.fourWeeks }, ...r.properties].map((p) => (
          <section key={p.slug} className={p.slug ? "card tile" : "card tile main"}>
            <div>
              <h3>{p.name}</h3>
              <p className="big">{rating(p.thisWeek.average)}{p.thisWeek.average !== null && <small> / 10</small>}</p>
              <Change now={p.thisWeek} before={p.lastWeek} />
              <p className="note">{reviews(p.thisWeek.count)} this week, {p.lastWeek.count} last week</p>
            </div>
            <div className="steady">
              <p className="note">Last 4 weeks</p>
              <p><b>{rating(p.fourWeeks.average)}</b> <span className="note">from {reviews(p.fourWeeks.count)}</span></p>
            </div>
          </section>
        ))}
      </div>

      {r.thisWeek.count < FEW_REVIEWS && (
        <p className="note hint">Only {reviews(r.thisWeek.count)} so far this week, so these averages can change quickly.
          The 4-week figures are a better guide.</p>
      )}

      <h2>Trends and topics</h2>
      <PeriodFilters filters={filters} today={today} />
      <p className="note">
        {place}, {day(filters.from, true)} to {day(filters.to, true)}: {reviews(r.period.count)}, average {rating(r.period.average)}
        {r.period.count > 0 && `, ${percent(r.period.negative / r.period.count)} negative`}.
        Negative means a score below {NEGATIVE_BELOW}.
      </p>

      <div className="pair">
        <section className="card">
          <h3>Average rating by week</h3>
          <TrendChart weeks={r.weeks} kind="average" />
        </section>
        <section className="card">
          <h3>Positive and negative reviews by week</h3>
          <p className="legend"><i className="positive" /> Positive <i className="negative" /> Negative</p>
          <TrendChart weeks={r.weeks} kind="mood" />
        </section>
      </div>

      {top.count > 0 && (
        <p className="insight">
          <strong>{percent(top.share)}</strong> of written negative reviews mentioned{" "}
          <strong>{top.topic.toLowerCase()}</strong> ({top.count} of {r.complaints.total}).
        </p>
      )}
      <div className="pair">
        <Topics title="What guests complain about" kind="complaint" data={r.complaints} filters={filters}
          note={`Share of the ${r.complaints.total} negative reviews with a written complaint. A review can mention several topics.`} />
        <Topics title="What guests praise" kind="praise" data={r.praise} filters={filters}
          note={`Share of the ${r.praise.total} reviews that say what they liked.`} />
      </div>

      <section className="card scroll">
        <h3>Compare properties</h3>
        <p className="note">Same dates, all four properties.</p>
        <table>
          <thead>
            <tr><th>Property</th><th>Average</th><th>Reviews</th><th>Negative</th><th>Top complaint</th><th>Booking.com score</th></tr>
          </thead>
          <tbody>
            {r.breakdown.map((p) => (
              <tr key={p.slug} className={p.slug === filters.property ? "selected" : undefined}>
                <td><Link href={href(filters, { property: p.slug })} scroll={false}>{p.name}</Link></td>
                <td><b>{rating(p.average)}</b></td>
                <td>{p.count}</td>
                <td>{p.count ? percent(p.negative / p.count) : "–"}</td>
                <td>{p.complaint?.topic ?? "–"}</td>
                <td>{rating(official.get(p.slug)?.officialScore ?? null)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <h2 id="reviews">Read the reviews</h2>
      <FeedFilters filters={filters} />
      <p className="note" role="status">{reviews(r.feed.total)} · {place}, {day(filters.from, true)} to {day(filters.to, true)}</p>
      {r.feed.total === 0 ? <p className="card empty">No reviews match. Try a longer date range or fewer filters.</p> : (
        <ul className="feed card">{r.feed.reviews.map((review) => <ReviewCard key={review.id} review={review} />)}</ul>
      )}
      {r.feed.pages > 1 && (
        <nav className="pager" aria-label="Review pages">
          {r.feed.page > 1 && <Link href={href(filters, { page: String(r.feed.page - 1) }, "#reviews")}>← Newer</Link>}
          <span>Page {r.feed.page} of {r.feed.pages}</span>
          {r.feed.page < r.feed.pages && <Link href={href(filters, { page: String(r.feed.page + 1) }, "#reviews")}>Older →</Link>}
        </nav>
      )}
    </main>
  );
}
