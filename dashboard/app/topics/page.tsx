// What guests praise and complain about.

import Link from "next/link";
import { Card, Change, NoData, PageHead, Quote, Spark, TopicIcon } from "../../components/bits";
import { PropertySelect, RangeControl } from "../../components/filter-bar";
import { loadData } from "../../lib/db";
import { count, link, percent, period, points } from "../../lib/format";
import { buildReport, parseFilters, PROPERTIES, sydneyToday } from "../../lib/report";

/** With fewer written complaints than this, a percentage says more than the data can. */
const ENOUGH_FOR_SHARE = 5;

export default async function Page({ searchParams }: PageProps<"/topics">) {
  const data = loadData();
  if (!data?.reviews.length) return <NoData />;
  const today = sydneyToday();
  const filters = parseFilters(await searchParams, today);
  const r = buildReport(data.reviews, filters, today);
  const topics = [...r.topics].sort((a, b) => b.complaints.count - a.complaints.count);
  const widest = Math.max(0.01, ...topics.flatMap((t) => [t.praise.share, t.complaints.share]));
  const top = topics[0];
  const compared = top.previousShare !== null;

  return (
    <>
      <PageHead title="Topics" note={`What guests mention at ${filters.property ? PROPERTIES[filters.property] : "all four properties"}, ${period(filters)}.`}>
        <PropertySelect filters={filters} /><RangeControl filters={filters} today={today} />
      </PageHead>

      {top.complaints.count > 0 && (
        <p className="headline">
          <strong>{percent(top.complaints.share)}</strong>
          <span>of written negative reviews mention <b>{top.topic.toLowerCase()}</b>
            {top.complaints.count > topics[1].complaints.count && ", more than any other topic"}. That is {top.complaints.count} of {r.complaints.total}.</span>
        </p>
      )}

      <Card top title="Praise and complaints by topic"
        note={`Praise is a share of the ${count(r.praise.total)} that say what guests liked. Complaints are a share of the ${
          count(r.complaints.total, "negative review")} with a written complaint. A review can mention several topics.`}>
        <div className="butterfly">
          <p aria-hidden><span><i className="key positive" />Praise</span><span /><span><i className="key negative" />Complaints</span><span>{compared && "Change in complaints"}</span></p>
          <ul>
            {topics.map((t) => (
              <li key={t.topic}>
                <Link className="positive" href={link("/reviews", filters, { topic: t.topic, mood: "positive" })}
                  aria-label={`${t.topic}: praised in ${percent(t.praise.share)} of reviews. Read them.`}>
                  <b>{percent(t.praise.share)}</b><span>{t.praise.count > 0 && <i style={{ width: percent(t.praise.share / widest) }} />}</span>
                </Link>
                <h3 className="h4"><TopicIcon topic={t.topic} />{t.topic}</h3>
                <Link className="negative" href={link("/reviews", filters, { topic: t.topic, mood: "negative" })}
                  aria-label={`${t.topic}: criticised in ${percent(t.complaints.share)} of negative reviews. Read them.`}>
                  <span>{t.complaints.count > 0 && <i style={{ width: percent(t.complaints.share / widest) }} />}</span><b>{percent(t.complaints.share)}</b>
                </Link>
                <span className="moved">
                  <Change now={t.complaints.share} before={t.previousShare} format={points} better="down" sure={false} />
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="note">
          {compared ? "Change is in percentage points, against the period of the same length just before. "
            : "There aren't enough earlier reviews to show how complaints have changed. "}
          {r.complaints.unmatched > 0 && `${count(r.complaints.unmatched, "complaint")} didn't fit any topic.`}
        </p>
      </Card>

      <Card top title="Where each complaint comes from" className="scroll"
        note="Share of each property's written negative reviews that mention the topic. Select a cell to read them.">
        <table className="heat">
          <thead><tr><th scope="col">Topic</th>{r.breakdown.map((p) => (
            <th scope="col" key={p.slug}>{p.name}<small>{count(p.complaints.total, "complaint")}</small></th>
          ))}</tr></thead>
          <tbody>
            {topics.map((t) => (
              <tr key={t.topic}>
                <th scope="row"><TopicIcon topic={t.topic} />{t.topic}</th>
                {r.breakdown.map((p) => {
                  const cell = p.complaints.topics.find((x) => x.topic === t.topic)!;
                  const enough = p.complaints.total >= ENOUGH_FOR_SHARE;
                  return (
                    <td key={p.slug}>
                      {cell.count === 0 ? <span>–<span className="sr-only">none</span></span> : (
                        <Link href={link("/reviews", filters, { property: p.slug, topic: t.topic, mood: "negative" })}
                          style={{ "--heat": enough ? `${Math.round(cell.share * 60)}%` : "0%" } as React.CSSProperties}
                          title={`${cell.count} of ${p.complaints.total} at ${p.name}`}>
                          {enough ? percent(cell.share) : `${cell.count} of ${p.complaints.total}`}
                        </Link>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <h2>In guests&apos; own words</h2>
      <div className="grid three">
        {topics.map((t) => (
          <Card key={t.topic} className="topic">
            <header>
              <h3><span className="chip"><TopicIcon topic={t.topic} /></span>{t.topic}</h3>
              <p className="note">{count(t.complaints.count, "complaint")}</p>
            </header>
            <Spark values={t.weeks.map((w) => w.count)} kind="bars" />
            <p className="note">Complaints by week</p>
            {t.quote ? <Quote quote={t.quote} showProperty={!filters.property} /> : <p className="note">No complaints about this in the period.</p>}
            {t.complaints.count > 0 && (
              <Link className="more" href={link("/reviews", filters, { topic: t.topic, mood: "negative" })}>
                Read {count(t.complaints.count, "complaint")}<span className="sr-only"> about {t.topic}</span>
              </Link>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}
