// The four properties side by side.

import Link from "next/link";
import { Card, Change, NoData, PageHead, Scale, Spark, Split, TopicIcon } from "../../components/bits";
import { RangeControl } from "../../components/filter-bar";
import { loadData } from "../../lib/db";
import { count, link, percent, period, rating } from "../../lib/format";
import { buildReport, FEW_REVIEWS, parseFilters, sydneyToday } from "../../lib/report";

type Shares = { total: number; topics: { topic: string; count: number; share: number }[] };

function TopTopics({ title, kind, data }: { title: string; kind: "positive" | "negative"; data: Shares }) {
  const topics = data.topics.filter((t) => t.count > 0).slice(0, 3);
  return (
    <div>
      <h3 className="h4">{title}</h3>
      {topics.length === 0 ? <p className="note">No comments yet</p> : (
        <ul className="tags">
          {topics.map((t) => <li key={t.topic} className={kind}><TopicIcon topic={t.topic} size={13} />{t.topic} <b>{t.count}</b></li>)}
        </ul>
      )}
    </div>
  );
}

export default async function Page({ searchParams }: PageProps<"/properties">) {
  const data = loadData();
  if (!data?.reviews.length) return <NoData />;
  const today = sydneyToday();
  const filters = { ...parseFilters(await searchParams, today), property: "" };
  const r = buildReport(data.reviews, filters, today);
  const ranked = r.breakdown.map((p) => ({
    ...p, now: r.properties.find((x) => x.slug === p.slug)!, official: data.updates.find((u) => u.property === p.slug),
  })).sort((a, b) => (b.average ?? 0) - (a.average ?? 0));

  return (
    <>
      <PageHead title="Properties" note={`Highest rated first, ${period(filters)}. Every score is on the same 1 to 10 scale.`}>
        <RangeControl filters={filters} today={today} />
      </PageHead>

      <div className="grid two">
        {ranked.map((p) => (
          <Card key={p.slug} className="property">
            <header>
              <div>
                <h2><Link href={link("/", filters, { property: p.slug })}>{p.name}</Link></h2>
                <p className="note">{count(p.count)} in this period</p>
              </div>
              <p className="figure">{rating(p.average)}<small>/ 10</small></p>
            </header>
            <Scale value={p.average} labels />
            <Split positive={p.count - p.negative} negative={p.negative} />
            <div className="trend">
              <div><h3 className="h4">Average by week</h3><p className="note">Dashed line is 7</p></div>
              <Spark values={p.weeks.map((w) => w.average)} kind="score" />
            </div>
            <div className="grid two topics-pair">
              <TopTopics title="Most praised" kind="positive" data={p.praise} />
              <TopTopics title="Most criticised" kind="negative" data={p.complaints} />
            </div>
            <footer>
              <span className="note">This week {rating(p.now.thisWeek.average)}, last week {rating(p.now.lastWeek.average)}</span>
              <Link href={link("/reviews", filters, { property: p.slug })}>Read reviews</Link>
            </footer>
          </Card>
        ))}
      </div>

      <Card top title="Side by side" note="Booking.com works out its own score, so it can differ a little from the average of the reviews held here." className="scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Property</th><th scope="col">Average</th><th scope="col">Reviews</th><th scope="col">Negative</th>
              <th scope="col">This week</th><th scope="col">Last week</th><th scope="col">Change</th><th scope="col">Booking.com score</th>
            </tr>
          </thead>
          <tbody>
            {ranked.map(({ now, official, ...p }) => (
              <tr key={p.slug}>
                <th scope="row"><Link href={link("/", filters, { property: p.slug })}>{p.name}</Link></th>
                <td><b>{rating(p.average)}</b></td>
                <td>{p.count}</td>
                <td>{p.count ? percent(p.negative / p.count) : "–"}</td>
                <td>{rating(now.thisWeek.average)} <small>from {now.thisWeek.count}</small></td>
                <td>{rating(now.lastWeek.average)} <small>from {now.lastWeek.count}</small></td>
                <td>
                  {now.thisWeek.average === null || now.lastWeek.average === null ? "–" : (
                    <Change now={now.thisWeek.average} before={now.lastWeek.average} format={(d) => d.toFixed(1)}
                      sure={Math.min(now.thisWeek.count, now.lastWeek.count) >= FEW_REVIEWS} />
                  )}
                </td>
                <td>{rating(official?.officialScore ?? null)}{official?.officialCount ? <small> from {official.officialCount}</small> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
