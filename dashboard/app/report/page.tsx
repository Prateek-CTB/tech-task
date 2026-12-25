// One week on one page, to print or save as a PDF for a weekly meeting.

import type { Metadata } from "next";
import { Card, Change, CommentRow, DataWarning, NoData, PageHead, TopicIcon } from "../../components/bits";
import { PrintButton, PropertySelect, WeekSelect } from "../../components/filter-bar";
import { loadData } from "../../lib/db";
import { count, day, percent, period, rating, shareOf } from "../../lib/format";
import { addDays, buildWeek, FEW_REVIEWS, mondayOf, parseFilters, PROPERTIES, sydneyToday } from "../../lib/report";

export const metadata: Metadata = { title: "Weekly report · Azzurro Hotels" };

const WEEKS_BACK = 12;
const oneDecimal = (n: number) => n.toFixed(1);

export default async function Page({ searchParams }: PageProps<"/report">) {
  const data = loadData();
  if (!data?.reviews.length) return <NoData />;
  const today = sydneyToday();
  const params = await searchParams;
  const filters = parseFilters(params, today);
  const r = buildWeek(data.reviews, { week: typeof params.week === "string" ? params.week : undefined, property: filters.property }, today);
  const { thisWeek, lastWeek, fourWeeks, previousFour } = r;
  const sure = Math.min(thisWeek.count, lastWeek.count) >= FEW_REVIEWS;
  const weeks = Array.from({ length: WEEKS_BACK + 1 }, (_, i) => addDays(mondayOf(today), -7 * i));
  const difference = thisWeek.average !== null && lastWeek.average !== null ? thisWeek.average - lastWeek.average : null;
  const top = r.complaints.topics[0];
  const others = r.written.filter((x) => !r.urgent.includes(x));

  return (
    <div className="report">
      <PageHead title="Weekly report" note={`${period(r)}, ${PROPERTIES[filters.property] ?? "all four properties"}${r.finished ? "" : ". This week isn't over yet"}.`}>
        <PropertySelect filters={filters} />
        <WeekSelect value={r.from} weeks={weeks.map((w, i) => ({ value: w, label: `${day(w)} – ${day(addDays(w, 6))}${i ? "" : " (so far)"}` }))} />
        <PrintButton />
      </PageHead>
      <DataWarning updates={data.updates} />

      <p className="summary">
        {thisWeek.count === 0 ? "No reviews were posted this week." : <>
          <b>{count(thisWeek.count, "guest")}</b> left a review, with an average of <b>{rating(thisWeek.average)}</b>
          {difference === null ? "" : Math.abs(difference) < 0.05 ? ", the same as the week before"
            : `, ${difference > 0 ? "up" : "down"} ${oneDecimal(Math.abs(difference))} from the week before`}.{" "}
          <b>{thisWeek.negative}</b> scored below 7.
          {top.count > 0 && <> {top.topic} was the most common complaint, in <b>{top.count} of {r.complaints.total}</b> written negative reviews.</>}
          {!sure && ` Fewer than ${FEW_REVIEWS} reviews in one of the two weeks, so treat the change with care.`}
        </>}
        {" "}Over 4 weeks the average is <b>{rating(fourWeeks.average)}</b>
        {previousFour.average !== null && `, against ${rating(previousFour.average)} in the 4 weeks before`}.
      </p>

      <Card top title="Ratings" className="scroll">
        <table>
          <thead><tr>
            <th scope="col">Property</th><th scope="col">This week</th><th scope="col">Week before</th><th scope="col">Change</th>
            <th scope="col">Below 7</th><th scope="col">4-week average</th>
          </tr></thead>
          <tbody>
            {r.properties.filter((p) => !filters.property || p.slug === filters.property).map((p) => (
              <tr key={p.slug}>
                <th scope="row">{p.name}</th>
                <td><b>{rating(p.thisWeek.average)}</b> <small>from {p.thisWeek.count}</small></td>
                <td>{rating(p.lastWeek.average)} <small>from {p.lastWeek.count}</small></td>
                <td>{p.thisWeek.average === null || p.lastWeek.average === null ? "–" : <Change now={p.thisWeek.average} before={p.lastWeek.average}
                  format={oneDecimal} sure={Math.min(p.thisWeek.count, p.lastWeek.count) >= FEW_REVIEWS} />}</td>
                <td>{p.thisWeek.negative} <small>of {p.thisWeek.count}</small></td>
                <td>{rating(p.fourWeeks.average)} <small>from {p.fourWeeks.count}</small></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div className="grid two">
        <Card top title="What to fix first" note={`Most common complaints over the 12 weeks to ${day(r.to)}.`}>
          {r.issues.length === 0 ? <p className="note">No topic was raised by three or more guests.</p> : (
            <ul className="lines">{r.issues.map((issue) => (
              <li key={issue.slug + issue.topic}>
                <TopicIcon topic={issue.topic} />
                <span>{issue.topic}<small>{[!filters.property && issue.name, issue.details.map((d) => `${d.problem} ${d.count}`).join(", ")].filter(Boolean).join(": ")}</small></span>
                <b>{percent(issue.count / issue.total)}</b>
              </li>
            ))}</ul>
          )}
        </Card>
        <Card top title="What guests mentioned this week" note={`${count(r.complaints.total, "written complaint")}, ${count(r.praise.total, "comment")} with praise.`}>
          {([["Complaints", r.complaints], ["Praise", r.praise]] as const).map(([title, list]) => list.total > 0 && (
            <div key={title}>
              <h3 className="h4">{title}</h3>
              <ul className="lines">{list.topics.filter((t) => t.count > 0).slice(0, 3).map((t) => (
                <li key={t.topic}><TopicIcon topic={t.topic} /><span>{t.topic}</span><b>{shareOf(t.count, list.total)}</b></li>
              ))}</ul>
            </div>
          ))}
          {r.complaints.total + r.praise.total === 0 && <p className="note">Nobody left a written comment.</p>}
        </Card>
      </div>

      <Card top title="Needs checking" note="Reviews that mention pests, theft, personal safety, or locks and privacy.">
        {r.urgent.length === 0 ? <p className="note">None this week.</p> : (
          <ul className="comments">{r.urgent.map((x) => <CommentRow key={x.id} review={x} />)}</ul>
        )}
      </Card>
      {others.length > 0 && (
        <Card top title="Other complaints" note={others.length > 4 ? `The newest 4 of ${others.length}.` : undefined}>
          <ul className="comments">{others.slice(0, 4).map((x) => <CommentRow key={x.id} review={x} />)}</ul>
        </Card>
      )}
      <p className="note">From Booking.com reviews. Topics are grouped automatically and can be wrong.</p>
    </div>
  );
}
