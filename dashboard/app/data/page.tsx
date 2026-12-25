// How fresh and complete the data is.

import { CircleCheck, TriangleAlert } from "lucide-react";
import { Card, DataWarning, NoData, PageHead } from "../../components/bits";
import { loadData } from "../../lib/db";
import { count, dataProblems, day, moment, rating } from "../../lib/format";
import { NEGATIVE_BELOW, PROPERTIES, summarise } from "../../lib/report";

const RESULTS: Record<string, string> = { ok: "Complete", failed: "Didn't finish", running: "Running or interrupted" };

export default function Page() {
  const data = loadData();
  if (!data?.reviews.length) return <NoData />;
  const problems = dataProblems(data.updates, Date.now());
  const rows = Object.entries(PROPERTIES).map(([slug, name]) => {
    const held = data.reviews.filter((r) => r.property === slug);
    const dates = held.map((r) => r.date).sort();
    return { slug, name, held, first: dates[0], last: dates.at(-1), update: data.updates.find((u) => u.property === slug),
      problem: problems.some((p) => p.slug === slug) };
  });

  return (
    <>
      <PageHead title="Data status" note="Where these numbers come from, and whether anything is missing." />
      <DataWarning updates={data.updates} />

      <Card top title="Reviews held" note={`${count(data.reviews.length)} from Booking.com.`} className="scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Property</th><th scope="col">Status</th><th scope="col">Last updated</th><th scope="col">Reviews</th>
              <th scope="col">Dates</th><th scope="col">Our average</th><th scope="col">Booking.com score</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.slug}>
                <th scope="row">{p.name}</th>
                <td>{p.problem
                  ? <span className="state warn"><TriangleAlert size={16} aria-hidden />Needs an update</span>
                  : <span className="state good"><CircleCheck size={16} aria-hidden />Up to date</span>}</td>
                <td>{p.update?.lastSuccess ? moment(p.update.lastSuccess) : "Not yet"}</td>
                <td>{p.held.length}</td>
                <td>{p.first && p.last ? `${day(p.first)} – ${day(p.last, true)}` : "–"}</td>
                <td>{rating(summarise(p.held).average)}</td>
                <td>{rating(p.update?.officialScore ?? null)}{p.update?.officialCount ? <small> from {p.update.officialCount}</small> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div className="grid halves">
        <Card top title="Recent updates" note="Times are in Sydney." className="scroll">
          <table>
            <thead><tr><th scope="col">Finished</th><th scope="col">Property</th><th scope="col">Result</th><th scope="col">New reviews</th></tr></thead>
            <tbody>
              {data.runs.map((run) => (
                <tr key={run.id}>
                  <td>{run.finishedAt ? moment(run.finishedAt) : "–"}</td>
                  <td>{PROPERTIES[run.property] ?? "File import"}</td>
                  <td>{run.source !== "booking.com" && run.status === "ok" ? "Loaded from a file" : RESULTS[run.status] ?? run.status}</td>
                  <td>{run.added}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card top title="How to read the numbers">
          <dl className="method">
            <div><dt>Weeks</dt><dd>Run Monday to Sunday, by the date the review was posted. The current week is still filling up.</dd></div>
            <div><dt>Negative</dt><dd>A score below {NEGATIVE_BELOW}. Everything else counts as positive.</dd></div>
            <div><dt>Complaint shares</dt><dd>Out of negative reviews that say what went wrong. Many guests leave only a score, which can&apos;t mention a topic.</dd></div>
            <div><dt>Coloured changes</dt><dd>Only used when both periods have at least 10 reviews. With fewer, one guest can move the average.</dd></div>
            <div><dt>Topics and translations</dt><dd>Made by AI, or by keywords when it isn&apos;t available. They can be wrong, so every figure links to its reviews.</dd></div>
          </dl>
        </Card>
      </div>
    </>
  );
}
