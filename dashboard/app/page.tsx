// Overview: how guests rate us now, what to fix first, and how that is changing.

import { ArrowRight, FileText } from "lucide-react";
import Link from "next/link";
import { Card, Change, CommentRow, DataWarning, NoData, PageHead, Quote, Scale, Spark, Split, TopicIcon } from "../components/bits";
import { TrendChart } from "../components/charts";
import { PropertySelect, RangeControl } from "../components/filter-bar";
import { ReviewCard } from "../components/review-card";
import { loadData } from "../lib/db";
import { count, day, link, percent, period, points, rating, shareOf } from "../lib/format";
import { addDays, buildReport, FEW_REVIEWS, NEGATIVE_BELOW, parseFilters, PROPERTIES, sydneyToday, URGENT, type Summary } from "../lib/report";

const oneDecimal = (n: number) => n.toFixed(1);
const sure = (...periods: Summary[]) => periods.every((p) => p.count >= FEW_REVIEWS);
const negativeShare = (s: Summary) => (s.count ? s.negative / s.count : null);

export default async function Page({ searchParams }: PageProps<"/">) {
  const data = loadData();
  if (!data?.reviews.length) return <NoData />;
  const today = sydneyToday();
  const filters = parseFilters(await searchParams, today);
  const r = buildReport(data.reviews, filters, today);
  const { thisWeek, lastWeek, fourWeeks, previousFour, lowest } = r;
  const name = PROPERTIES[filters.property];
  const top = r.complaints.topics[0];
  const busiest = Math.max(1, ...r.spread.map((s) => s.count));
  const oneWeek = filters.range === "this" || filters.range === "last";
  const recently = { range: "", from: "", to: "" }; // issues always cover the last 12 weeks

  return (
    <>
      <PageHead title={name ?? "Overview"} note={name ? "How guests rate this property, and what to fix first." : "How guests rate the four properties, and what to fix first."}>
        <PropertySelect filters={filters} />
        <Link className="button print" href={link("/report", filters)}><FileText size={16} aria-hidden />Weekly report</Link>
      </PageHead>
      <DataWarning updates={data.updates} />

      <div className="kpis">
        <Card className="hero">
          <header><h2>This week so far</h2><p className="note">{day(r.monday)} – {day(addDays(r.monday, 6))}</p></header>
          <p className="figure">{rating(thisWeek.average)}<small>/ 10</small>
            <Change now={thisWeek.average} before={lastWeek.average} format={oneDecimal} sure={sure(thisWeek, lastWeek)} /></p>
          <Scale value={thisWeek.average} labels />
          <p className="note">
            {thisWeek.count ? `${count(thisWeek.count)} so far. ` : "No reviews yet this week. "}
            {lastWeek.average === null ? "There were none last week to compare." : `Last week averaged ${rating(lastWeek.average)} from\u00a0${lastWeek.count}.`}
            {thisWeek.count > 0 && thisWeek.count < FEW_REVIEWS && " Too few to judge yet: the 4-week average is a better guide."}
          </p>
        </Card>
        <Card className="kpi">
          <h2>Average, last 4 weeks</h2>
          <p className="figure">{rating(fourWeeks.average)}<Change now={fourWeeks.average} before={previousFour.average} format={oneDecimal} sure={sure(fourWeeks, previousFour)} /></p>
          <Spark values={r.recentWeeks.map((w) => w.average)} kind="score" />
          <p className="note">{previousFour.count ? `${rating(previousFour.average)} in the 4 weeks before` : "Nothing earlier to compare"}</p>
        </Card>
        <Card className="kpi">
          <h2>Negative, last 4 weeks</h2>
          <p className="figure">{fourWeeks.count ? percent(negativeShare(fourWeeks)!) : "–"}
            <Change now={negativeShare(fourWeeks)} before={negativeShare(previousFour)} format={points} better="down" sure={sure(fourWeeks, previousFour)} /></p>
          <Spark values={r.recentWeeks.map(negativeShare)} kind="share" />
          <p className="note">{fourWeeks.negative} of {fourWeeks.count} scored below {NEGATIVE_BELOW}</p>
        </Card>
        <Card className="kpi">
          <h2>Reviews, last 4 weeks</h2>
          <p className="figure">{fourWeeks.count}<Change now={fourWeeks.count} before={previousFour.count} format={String} better="neither" sure={false} /></p>
          <Spark values={r.recentWeeks.map((w) => w.count)} kind="bars" />
          <p className="note">{previousFour.count} in the same days of the 4 weeks before</p>
        </Card>
      </div>

      <Card top title="Needs checking" className="urgent-card"
        note={r.urgent.length ? `${count(r.urgent.length)} in the last 4 weeks mentioned pests, theft, personal safety, or locks and privacy.`
          : "No review in the last 4 weeks mentioned pests, theft, personal safety, or locks and privacy."}
        action={r.urgent.length > 0 && <Link className="more" href={link("/reviews", filters, { ...recently, range: "4", topic: URGENT })}>
          Read {r.urgent.length === 1 ? "it" : `all ${r.urgent.length}`}<span className="sr-only"> of the urgent reviews</span><ArrowRight size={16} aria-hidden /></Link>}>
        {r.urgent.length > 0 && <ul className="comments two">{r.urgent.slice(0, 4).map((x) => <CommentRow key={x.id} review={x} />)}</ul>}
      </Card>

      <section aria-labelledby="fix">
        <div className="section">
          <div><h2 id="fix">What to fix first</h2>
            <p className="note">{name ? "The most common complaints here" : "The most common complaint at each property"} over the last 12 weeks. Those raised most in the last 4 come first.</p></div>
          <Link className="more" href={link("/topics", filters)}>All topics<ArrowRight size={16} aria-hidden /></Link>
        </div>
        {r.issues.length === 0 ? <Card className="empty"><p>No topic has been raised by three or more guests in the last 12 weeks.</p></Card> : (
          <ol className="grid two issues">
            {r.issues.map((issue) => (
              <li key={issue.slug + issue.topic} className="card">
                <header>
                  <span className="chip"><TopicIcon topic={issue.topic} size={18} /></span>
                  <div><h3>{issue.topic}</h3>{!name && <p className="note">{issue.name}</p>}</div>
                  <p className="share"><b>{percent(issue.count / issue.total)}</b><span>of complaints</span></p>
                </header>
                <div className="meter" aria-hidden><i style={{ width: percent(issue.count / issue.total) }} /></div>
                <p className="facts">{issue.count} of {issue.total} written complaints. {issue.recent} in the last 4 weeks, {issue.before} in the 4 before.</p>
                {issue.details.length > 0 && (
                  <p className="facts details">Mentions: {issue.details.map((d) => <span key={d.problem}><TopicIcon topic={d.problem} size={14} />{d.problem} <b>{d.count}</b></span>)}</p>
                )}
                {issue.quote && <Quote quote={issue.quote} />}
                <Link className="more" href={link("/reviews", filters, { ...recently, property: issue.slug, topic: issue.topic, mood: "negative" })}>
                  Read {count(issue.count, "complaint")}<span className="sr-only"> about {issue.topic} at {issue.name}</span><ArrowRight size={16} aria-hidden />
                </Link>
              </li>
            ))}
          </ol>
        )}
      </section>

      <Card top title="Properties at a glance" className="scroll"
        note={lowest && `${lowest.name} has the lowest rating right now: ${rating(lowest.fourWeeks.average)} over the last 4 weeks, from ${count(lowest.fourWeeks.count)}.`}
        action={<Link className="more" href={link("/properties", filters)}>Compare<ArrowRight size={16} aria-hidden /></Link>}>
        <table className="glance">
          <thead><tr>
            <th scope="col">Property</th><th scope="col">Last 4 weeks</th><th scope="col">This week</th><th scope="col">Last week</th>
            <th scope="col">Negative, 4 weeks</th><th scope="col">Average, 12 weeks</th>
          </tr></thead>
          <tbody>
            {r.properties.map((p) => (
              <tr key={p.slug} className={p.slug === filters.property ? "chosen" : undefined}>
                <th scope="row"><Link href={link("/", filters, { property: p.slug })}>{p.name}</Link></th>
                <td><div className="with-scale"><b>{rating(p.fourWeeks.average)}</b><Scale value={p.fourWeeks.average} /><small>from {p.fourWeeks.count}</small></div></td>
                <td><span className="inline">{rating(p.thisWeek.average)}<Change now={p.thisWeek.average} before={p.lastWeek.average} format={oneDecimal} sure={sure(p.thisWeek, p.lastWeek)} /><small>from {p.thisWeek.count}</small></span></td>
                <td>{rating(p.lastWeek.average)} <small>from {p.lastWeek.count}</small></td>
                <td>{p.fourWeeks.count ? percent(negativeShare(p.fourWeeks)!) : "–"}</td>
                <td><Spark values={p.weeks.map((w) => w.average)} kind="score" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <section aria-labelledby="trends">
        <div className="section">
          <div><h2 id="trends">Trends</h2>
            <p className="note">{period(filters)}: {count(r.period.count)}, average {rating(r.period.average)}.{oneWeek && " The weekly charts show the 12 weeks up to then."}</p></div>
          <RangeControl filters={filters} today={today} />
        </div>
        <div className="grid wide-left">
          <Card title="Average rating by week" note={r.allWeeks ? "The grey line is all four properties together." : r.weeks.at(-1)?.week === r.monday ? "The current week is dashed because it isn't over yet." : undefined}>
            <TrendChart weeks={r.weeks} compare={r.allWeeks} currentWeek={r.monday} kind="average" height={300} />
          </Card>
          <Card title="Scores guests gave" note={`Negative is below ${NEGATIVE_BELOW}.`}>
            <Split positive={r.period.count - r.period.negative} negative={r.period.negative} />
            <ul className="spread">
              {r.spread.map((s) => (
                <li key={s.score}>
                  <span>{s.score}<span className="sr-only"> out of 10: </span></span>
                  <span aria-hidden><i className={s.score < NEGATIVE_BELOW ? "negative" : "positive"} style={{ width: percent(s.count / busiest) }} /></span>
                  <b>{s.count}</b>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Positive and negative reviews by week" action={<p className="legend"><span><i className="key positive" />Positive</span><span><i className="key negative" />Negative</span></p>}>
            <TrendChart weeks={r.weeks} currentWeek={r.monday} kind="mood" height={350} />
          </Card>
          <Card title="What guests talk about" className="talk">
            {top.count > 0 && <p className="note"><b>{shareOf(top.count, r.complaints.total)}</b> {r.complaints.total >= 5 && "of "}written negative reviews mention {top.topic.toLowerCase()}.</p>}
            {([["Complaints", "negative", r.complaints], ["Praise", "positive", r.praise]] as const).map(([title, kind, data]) => (
              <div key={title} className="facets">
                <h4>{title}</h4>
                <ul>{data.topics.filter((t) => t.count > 0).slice(0, 4).map((t) => (
                  <li key={t.topic}><Link href={link("/reviews", filters, { topic: t.topic, mood: kind })}><TopicIcon topic={t.topic} />{t.topic}<b>{shareOf(t.count, data.total)}</b></Link></li>
                ))}</ul>
                {data.total === 0 && <p className="note">No written comments in this period.</p>}
              </div>
            ))}
          </Card>
        </div>
      </section>

      <section aria-labelledby="latest">
        <div className="section">
          <div><h2 id="latest">Latest complaints</h2><p className="note">The newest negative reviews with a comment.</p></div>
          <Link className="more" href={link("/reviews", filters, { mood: "negative" })}>All negative reviews<ArrowRight size={16} aria-hidden /></Link>
        </div>
        {r.latest.length === 0 ? <Card className="empty"><p>No written complaints yet.</p></Card> : (
          <ul className="grid three">{r.latest.map((review) => <li key={review.id} className="card"><ReviewCard review={review} brief /></li>)}</ul>
        )}
      </section>
    </>
  );
}
