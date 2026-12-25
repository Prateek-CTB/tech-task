// What guests praise and complain about.

import Link from "next/link";
import { Card, Change, NoData, PageHead, Quote, Spark, TopicIcon } from "../../components/bits";
import { PropertySelect, RangeControl } from "../../components/filter-bar";
import { loadData } from "../../lib/db";
import { count, link, percent, period, points, shareOf } from "../../lib/format";
import { buildReport, FEW_REVIEWS, parseFilters, PROPERTIES, sydneyToday } from "../../lib/report";

const WHEN: Partial<Record<string, string>> = { this: " this week", last: " last week" };

export default async function Page({ searchParams }: PageProps<"/topics">) {
  const data = loadData();
  if (!data?.reviews.length) return <NoData />;
  const today = sydneyToday();
  const filters = parseFilters(await searchParams, today);
  const r = buildReport(data.reviews, filters, today);
  const topics = [...r.topics].sort((a, b) => b.complaints.count - a.complaints.count);
  const widest = Math.max(0.01, ...topics.flatMap((t) => [t.praise.share, t.complaints.share]));
  const top = topics[0];
  const total = r.complaints.total;
  const few = !shareOf(0, total).endsWith("%");
  const when = WHEN[filters.range] ?? "";
  const compared = top.previousShare !== null;

  return (
    <>
      <PageHead title="Topics" note={`${filters.property ? PROPERTIES[filters.property] : "All four properties"}, ${period(filters)}.`}>
        <PropertySelect filters={filters} /><RangeControl filters={filters} today={today} />
      </PageHead>

      {top.complaints.count === 0 ? <p className="note">No written negative reviews mention a topic{when || " in this period"}.</p> : (
        <p className="headline">
          <strong>{shareOf(top.complaints.count, total)}</strong>
          <span>{few ? "" : "of "}written negative reviews{when} mention <b>{top.topic.toLowerCase()}</b>
            {top.complaints.count > topics[1].complaints.count && ", more than any other topic"}.
            {!few && ` That is ${top.complaints.count} of ${total}.`}
            {total < FEW_REVIEWS && " With so few comments, one guest can change this a lot."}</span>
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
                  aria-label={`${shareOf(t.praise.count, r.praise.total)} praise ${t.topic}. Read them.`}>
                  <b>{shareOf(t.praise.count, r.praise.total)}</b><span>{t.praise.count > 0 && <i style={{ width: percent(t.praise.share / widest) }} />}</span>
                </Link>
                <h3 className="h4"><TopicIcon topic={t.topic} />{t.topic}</h3>
                <Link className="negative" href={link("/reviews", filters, { topic: t.topic, mood: "negative" })}
                  aria-label={`${shareOf(t.complaints.count, total)} complain about ${t.topic}. Read them.`}>
                  <span>{t.complaints.count > 0 && <i style={{ width: percent(t.complaints.share / widest) }} />}</span><b>{shareOf(t.complaints.count, total)}</b>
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

      {r.facilities[0].count > 0 && (
        <Card top title="Facilities in detail"
          note={`What exactly is wrong, out of ${count(total, "written complaint")}. A dirty bathroom counts here as well as under cleanliness.`}>
          <ul className="bars">
            {r.facilities.filter((p) => p.count > 0).map((p) => (
              <li key={p.problem}>
                <Link href={link("/reviews", filters, { topic: p.problem, mood: "negative" })}>
                  <span><TopicIcon topic={p.problem} />{p.problem}</span>
                  <span><i className="negative" style={{ width: percent(p.count / r.facilities[0].count) }} /></span>
                  <b>{p.count}<span className="sr-only"> complaints</span></b><small>{total >= 5 && percent(p.share)}</small>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {total > 0 && <Card top title="Where each complaint comes from" className="scroll"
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
                  const value = shareOf(cell.count, p.complaints.total);
                  return (
                    <td key={p.slug}>
                      {cell.count === 0 ? <span>–<span className="sr-only">none</span></span> : (
                        <Link href={link("/reviews", filters, { property: p.slug, topic: t.topic, mood: "negative" })}
                          style={{ "--heat": value.endsWith("%") ? `${Math.round(cell.share * 60)}%` : "0%" } as React.CSSProperties}
                          title={`${cell.count} of ${p.complaints.total} at ${p.name}`}>
                          {value}
                        </Link>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>}

      {total > 0 && <h2>In guests&apos; own words</h2>}
      <div className="grid three">
        {topics.filter((t) => t.complaints.count > 0).map((t) => (
          <Card key={t.topic} className="topic">
            <header>
              <h3><span className="chip"><TopicIcon topic={t.topic} /></span>{t.topic}</h3>
              <p className="note">{count(t.complaints.count, "complaint")}</p>
            </header>
            <Spark values={t.weeks.map((w) => w.count)} kind="bars" />
            <p className="note">Complaints by week{when && ", over 12 weeks"}</p>
            {t.quote && <Quote quote={t.quote} showProperty={!filters.property} />}
            <Link className="more" href={link("/reviews", filters, { topic: t.topic, mood: "negative" })}>
              Read {count(t.complaints.count, "complaint")}<span className="sr-only"> about {t.topic}</span>
            </Link>
          </Card>
        ))}
      </div>
    </>
  );
}
