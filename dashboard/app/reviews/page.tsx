// Search, filter and read every review.

import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { Card, NoData, PageHead, Scale, Split, TopicIcon } from "../../components/bits";
import { PropertySelect, RangeControl, ReviewFilters } from "../../components/filter-bar";
import { ReviewCard } from "../../components/review-card";
import { loadData } from "../../lib/db";
import { count, link, period, rating } from "../../lib/format";
import { buildReport, parseFilters, PROPERTIES, sydneyToday } from "../../lib/report";

export default async function Page({ searchParams }: PageProps<"/reviews">) {
  const data = loadData();
  if (!data?.reviews.length) return <NoData />;
  const today = sydneyToday();
  const filters = parseFilters(await searchParams, today);
  const { feed } = buildReport(data.reviews, filters, today);
  const current = {
    mood: filters.mood === "all" ? "" : filters.mood, topic: filters.topic, q: filters.q, sort: filters.sort === "newest" ? "" : filters.sort,
  };
  const lists = [
    { title: "Complaints", kind: "negative" as const, topics: feed.complaints.topics },
    { title: "Praise", kind: "positive" as const, topics: feed.praise.topics },
  ].filter((l) => filters.mood === "all" || l.kind === filters.mood);

  return (
    <>
      <PageHead title="Reviews" note={`${filters.property ? PROPERTIES[filters.property] : "All four properties"}, ${period(filters)}.`}>
        <PropertySelect filters={filters} /><RangeControl filters={filters} today={today} />
      </PageHead>
      <ReviewFilters filters={filters} />

      <div className="reading">
        <div>
          <h2 className="sr-only">Results</h2>
          <p className="found" role="status">
            {count(feed.total)}{filters.q && ` mentioning “${filters.q}”`}{feed.pages > 1 && `, page ${feed.page} of ${feed.pages}`}
          </p>
          {feed.total === 0 ? (
            <Card className="empty"><h3>No reviews match</h3><p>Try a longer date range or fewer filters.</p></Card>
          ) : (
            <ul className="feed">{feed.reviews.map((review) => <li key={review.id} className="card"><ReviewCard review={review} /></li>)}</ul>
          )}
          {feed.pages > 1 && (
            <nav className="pager" aria-label="Review pages">
              {feed.page > 1 ? <Link href={link("/reviews", filters, { ...current, page: String(feed.page - 1) })}><ChevronLeft size={16} aria-hidden />Previous</Link> : <span />}
              <span>Page {feed.page} of {feed.pages}</span>
              {feed.page < feed.pages ? <Link href={link("/reviews", filters, { ...current, page: String(feed.page + 1) })}>Next<ChevronRight size={16} aria-hidden /></Link> : <span />}
            </nav>
          )}
        </div>

        {feed.total > 0 && (
          <aside aria-label="Summary of these reviews">
            <Card>
              <h2>These reviews</h2>
              <p className="figure">{rating(feed.summary.average)}<small>/ 10 average</small></p>
              <Scale value={feed.summary.average} labels />
              <Split positive={feed.summary.count - feed.summary.negative} negative={feed.summary.negative} />
              {lists.map(({ title, kind, topics }) => {
                const shown = topics.filter((t) => t.count > 0).slice(0, 5);
                return shown.length > 0 && (
                  <div key={title} className="facets">
                    <h3 className="h4">{title}</h3>
                    <ul>
                      {shown.map((t) => (
                        <li key={t.topic}>
                          <Link href={link("/reviews", filters, { ...current, topic: t.topic, mood: kind })}>
                            <TopicIcon topic={t.topic} />{t.topic}<b>{t.count}</b>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </Card>
          </aside>
        )}
      </div>
    </>
  );
}
