// Turns stored reviews into the numbers shown on the dashboard. No database or UI code here.

export const PROPERTIES: Record<string, string> = {
  "olympic-paddington": "Olympic Hotel Paddington",
  "venus-potts-point-sydney": "Potts Point",
  "venus-surry-hills": "Central Sydney",
  "chateau-de-venus": "Darling Harbour",
};

export const TOPICS = [
  "Cleanliness", "Check-in", "Staff", "Noise", "Facilities", "Location", "Room condition", "Value for money",
  "Safety and security",
];

/** What exactly is wrong, for topics too broad to act on. The collector finds the same problems (collector/topics.py). */
export const FACILITY_PROBLEMS = [
  "Bathrooms", "Air conditioning and heating", "Kitchen and meals", "Wi-Fi", "Lifts and stairs", "Towels and toiletries",
  "Lockers and power points",
];
/** Problems someone should look into straight away, whatever the score. Most serious last. */
export const URGENT_PROBLEMS = ["Pests", "Locks and privacy", "Theft", "Personal safety"];
/** Stands for any urgent problem in the review filter. */
export const URGENT = "Urgent";

export const NEGATIVE_BELOW = 7;
/** Below this many reviews an average can swing on one or two guests, so it is shown without judgement. */
export const FEW_REVIEWS = 10;
/** A property needs this many reviews in 4 weeks before it is called the lowest rated. */
const ENOUGH_TO_RANK = 5;
/** Complaints from this many guests about one topic at one property make it an issue. */
const ENOUGH_FOR_ISSUE = 3;
export const PAGE_SIZE = 10;

export type Review = {
  id: string; property: string; date: string; score: number; title: string; liked: string; disliked: string;
  room: string; nights: number | null; stayMonth: string; traveller: string; country: string;
  praise: string[]; complaints: string[]; problems: string[];
  /** The words that mention each problem, or empty if they aren't known. */
  excerpts?: Record<string, string>;
  /** English version of a review in another language. Boxes that needed no translation are empty. */
  translation?: { language: string; title: string; liked: string; disliked: string };
};

export type Summary = { count: number; average: number | null; negative: number };

export type Filters = {
  range: "this" | "last" | "4" | "12" | "26" | "custom"; from: string; to: string; property: string;
  mood: "all" | "positive" | "negative"; topic: string; q: string; sort: "newest" | "lowest" | "highest"; page: number;
};

// ---------- dates (plain YYYY-MM-DD strings, so time zones can't shift them) ----------

export const sydneyToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney" }).format(new Date());

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function mondayOf(date: string): string {
  return addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));
}

// ---------- filters ----------

const isDate = (v?: string): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

export function parseFilters(params: Record<string, string | string[] | undefined>, today: string): Filters {
  const get = (key: string) => (Array.isArray(params[key]) ? params[key][0] : params[key]);
  const range = (["this", "last", "4", "12", "26", "custom"] as const).find((r) => r === get("range")) ?? "12";
  const monday = mondayOf(today);
  let to = range === "last" ? addDays(monday, -1) : today;
  let from = addDays(monday, { this: 0, last: -7, 4: -21, 12: -77, 26: -175, custom: -77 }[range]);
  if (range === "custom") {
    const [a, b] = [get("from"), get("to")];
    if (isDate(a)) from = a;
    if (isDate(b)) to = b;
    if (from > to) [from, to] = [to, from];
  }
  const property = get("property") ?? "";
  const topic = get("topic") ?? "";
  return {
    range, from, to,
    property: property in PROPERTIES ? property : "",
    mood: (["positive", "negative"] as const).find((m) => m === get("mood")) ?? "all",
    topic: [...TOPICS, ...FACILITY_PROBLEMS, ...URGENT_PROBLEMS, URGENT].includes(topic) ? topic : "",
    q: (get("q") ?? "").trim().slice(0, 100),
    sort: (["lowest", "highest"] as const).find((s) => s === get("sort")) ?? "newest",
    page: Math.max(1, Math.floor(Number(get("page"))) || 1),
  };
}

// ---------- numbers ----------

export function summarise(reviews: Review[]): Summary {
  const count = reviews.length;
  return {
    count,
    average: count ? reviews.reduce((sum, r) => sum + r.score, 0) / count : null,
    negative: reviews.filter((r) => r.score < NEGATIVE_BELOW).length,
  };
}

const between = (reviews: Review[], from: string, to: string) => reviews.filter((r) => r.date >= from && r.date <= to);

/** Guests often write "Nothing" when asked what they disliked. */
const says = (text: string) => !!text && !/^(nothing( really| much| at all)?|none|nil|no|not much|n\/?a|-)[\s.!]*$/i.test(text);

/** The problems that explain a topic. Others in the same review belong to a different topic. */
const EXPLAINS: Partial<Record<string, string[]>> = {
  Facilities: FACILITY_PROBLEMS, Cleanliness: ["Bathrooms", "Kitchen and meals", "Towels and toiletries", "Pests"],
  "Safety and security": ["Theft", "Personal safety", "Locks and privacy"],
};

const complains = (r: Review) => r.score < NEGATIVE_BELOW && says(r.translation?.disliked || r.disliked);
const isUrgent = (r: Review) => r.problems.some((p) => URGENT_PROBLEMS.includes(p));
/** The urgent problems in a review, most serious first, and the words that raised the first of them. */
export function alert(r: Review) {
  const problems = [...URGENT_PROBLEMS].reverse().filter((p) => r.problems.includes(p));
  const full = r.translation?.disliked || r.disliked;
  return { problems, text: (!r.translation && r.excerpts?.[problems[0]]) || full };
}
const newest = (a: Review, b: Review) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id);

/** How many of these reviews mention each problem, most common first. */
const countProblems = (reviews: Review[], problems: string[]) => problems
  .map((problem) => ({ problem, count: reviews.filter((r) => r.problems.includes(problem)).length }))
  .sort((a, b) => b.count - a.count);

/**
 * Topic shares. Complaints are counted among negative reviews that say what went wrong, because
 * about half of all reviews are a score with no comment and can't mention any topic.
 */
export function topicShares(reviews: Review[], kind: "complaints" | "praise") {
  const base = kind === "complaints"
    ? reviews.filter(complains)
    : reviews.filter((r) => says(r.translation?.liked || r.liked));
  const topics = TOPICS.map((topic) => {
    const count = base.filter((r) => r[kind].includes(topic)).length;
    return { topic, count, share: base.length ? count / base.length : 0 };
  }).sort((a, b) => b.count - a.count);
  return { total: base.length, unmatched: base.filter((r) => !r[kind].length).length, topics };
}

export function weekly(reviews: Review[], from: string, to: string) {
  const weeks: { week: string; count: number; average: number | null; negative: number; positive: number }[] = [];
  for (let week = mondayOf(from); week <= to; week = addDays(week, 7)) {
    const s = summarise(between(reviews, week, addDays(week, 6)));
    weeks.push({ week, ...s, positive: s.count - s.negative });
  }
  return weeks;
}

export type Quote = { text: string; score: number; date: string; property: string };

const english = (r: Review, box: "liked" | "disliked") => r.translation?.[box] || r[box];

/** A guest's own words about a topic: a comment about little else, long enough to say something. */
function quoteFor(reviews: Review[], topic: string, kind: "complaints" | "praise" = "complaints"): Quote | null {
  const box = kind === "complaints" ? "disliked" : "liked";
  const best = reviews.filter((r) => r[kind].includes(topic) && says(english(r, box)))
    .map((r) => ({ r, text: english(r, box) }))
    // Accents and other scripts suggest a comment that hasn't been translated yet: use it only if there is nothing else.
    .map((c) => ({ ...c, rank: Math.abs(c.text.length - 90) + 60 * c.r[kind].length
      + (!c.r.translation && /[\u00c0-\u02af\u0370-\u1fff\u2e80-\ud7ff]/.test(c.text) ? 1000 : 0) }))
    .sort((a, b) => a.rank - b.rank || b.r.date.localeCompare(a.r.date) || a.r.id.localeCompare(b.r.id))[0];
  if (!best) return null;
  const text = best.text.length <= 180 ? best.text : `${best.text.slice(0, 180).replace(/[\s,.;:!-]+\S*$/, "")}…`;
  return { text, score: best.r.score, date: best.r.date, property: best.r.property };
}

const mentions = (r: Review, q: string) => [r.title, r.liked, r.disliked, r.translation?.title, r.translation?.liked,
  r.translation?.disliked].some((text) => text?.toLowerCase().includes(q));

export function buildReport(all: Review[], filters: Filters, today: string) {
  const monday = mondayOf(today);
  const of = (list: Review[], slug: string) => (slug ? list.filter((r) => r.property === slug) : list);
  const thisWeek = between(all, monday, today);
  const lastWeek = between(all, addDays(monday, -7), addDays(monday, -1));
  const fourWeeks = between(all, addDays(monday, -21), today);
  // The current week is unfinished, so stop at the same weekday to compare like with like.
  const previousFour = between(all, addDays(monday, -49), addDays(today, -28));
  const twelveWeeks = between(all, addDays(monday, -77), today);
  const { property } = filters;

  const properties = Object.entries(PROPERTIES).map(([slug, name]) => ({
    slug, name,
    thisWeek: summarise(of(thisWeek, slug)),
    lastWeek: summarise(of(lastWeek, slug)),
    fourWeeks: summarise(of(fourWeeks, slug)),
    weeks: weekly(of(all, slug), addDays(monday, -77), today),
  }));
  const lowest = properties
    .filter((p) => p.fourWeeks.count >= ENOUGH_TO_RANK)
    .sort((a, b) => a.fourWeeks.average! - b.fourWeeks.average!)[0] ?? null;

  const issues = properties.filter((p) => !property || p.slug === property).flatMap((p) => {
    const list = of(twelveWeeks, p.slug);
    const { total, topics } = topicShares(list, "complaints");
    const recent = topicShares(of(fourWeeks, p.slug), "complaints").topics;
    const before = topicShares(of(previousFour, p.slug), "complaints").topics;
    const countIn = (list: { topic: string; count: number }[], topic: string) => list.find((t) => t.topic === topic)!.count;
    return topics.filter((t) => t.count >= ENOUGH_FOR_ISSUE).slice(0, property ? 4 : 1).map(({ topic, count }) => ({
      slug: p.slug, name: p.name, topic, count, total,
      details: countProblems(list.filter((r) => complains(r) && r.complaints.includes(topic)), EXPLAINS[topic] ?? [])
        .filter((d) => d.count > 1).slice(0, 3),
      recent: countIn(recent, topic), before: countIn(before, topic),
      quote: quoteFor(list.filter((r) => r.score < NEGATIVE_BELOW), topic),
    }));
  }).sort((a, b) => b.recent - a.recent || b.count - a.count);

  const period = between(all, filters.from, filters.to);
  const scoped = of(period, property);
  // One week makes no trend, so weekly charts show the 12 weeks up to it.
  const chartFrom = filters.range === "this" || filters.range === "last" ? addDays(filters.from, -77) : filters.from;
  const charted = between(all, chartFrom, filters.to);
  const complaints = topicShares(scoped, "complaints");
  const praise = topicShares(scoped, "praise");

  // The period before has the same length, in whole weeks so that weekdays line up.
  const days = (Date.parse(filters.to) - Date.parse(filters.from)) / 86_400_000 + 1;
  const back = -7 * Math.ceil(days / 7);
  const previousFrom = addDays(filters.from, back);
  const previous = topicShares(of(between(all, previousFrom, addDays(filters.to, back)), property), "complaints");
  const comparable = complaints.total >= FEW_REVIEWS && previous.total >= FEW_REVIEWS
    && all.some((r) => r.date <= previousFrom);

  const topics = TOPICS.map((topic) => ({
    topic,
    complaints: complaints.topics.find((t) => t.topic === topic)!,
    praise: praise.topics.find((t) => t.topic === topic)!,
    previousShare: comparable ? previous.topics.find((t) => t.topic === topic)!.share : null,
    weeks: weekly(of(charted, property).filter((r) => r.score < NEGATIVE_BELOW && r.complaints.includes(topic)), chartFrom, filters.to),
    quote: quoteFor(scoped.filter((r) => r.score < NEGATIVE_BELOW), topic),
  }));

  const breakdown = properties.map(({ slug, name }) => {
    const list = of(period, slug);
    return { slug, name, ...summarise(list), complaints: topicShares(list, "complaints"), praise: topicShares(list, "praise"),
      weeks: weekly(of(charted, slug), chartFrom, filters.to) };
  });

  const q = filters.q.toLowerCase();
  const feed = scoped
    .filter((r) => filters.mood === "all" || (r.score < NEGATIVE_BELOW) === (filters.mood === "negative"))
    .filter((r) => !filters.topic || r.problems.includes(filters.topic) || (filters.topic === URGENT && isUrgent(r))
      || (filters.mood !== "positive" && r.complaints.includes(filters.topic))
      || (filters.mood !== "negative" && r.praise.includes(filters.topic)))
    .filter((r) => !q || mentions(r, q))
    .sort((a, b) => (filters.sort === "newest" ? 0 : (a.score - b.score) * (filters.sort === "lowest" ? 1 : -1))
      || newest(a, b));
  const pages = Math.max(1, Math.ceil(feed.length / PAGE_SIZE));
  const page = Math.min(filters.page, pages);

  return {
    monday, properties, lowest, issues,
    thisWeek: summarise(of(thisWeek, property)),
    lastWeek: summarise(of(lastWeek, property)),
    fourWeeks: summarise(of(fourWeeks, property)),
    previousFour: summarise(of(previousFour, property)),
    recentWeeks: weekly(of(all, property), addDays(monday, -77), today),
    latest: of(all, property).filter(complains).sort(newest).slice(0, 3),
    urgent: of(fourWeeks, property).filter(isUrgent).sort(newest),
    facilities: countProblems(scoped.filter(complains), FACILITY_PROBLEMS)
      .map((p) => ({ ...p, share: complaints.total ? p.count / complaints.total : 0 })),
    written: scoped.filter(complains).sort(newest),
    period: summarise(scoped),
    spread: Array.from({ length: 10 }, (_, i) => 10 - i).map((score) =>
      ({ score, count: scoped.filter((r) => Math.floor(r.score) === score).length })),
    weeks: weekly(of(charted, property), chartFrom, filters.to),
    allWeeks: property ? weekly(charted, chartFrom, filters.to) : null,
    complaints, praise, topics, breakdown,
    feed: {
      total: feed.length, page, pages, summary: summarise(feed),
      complaints: topicShares(feed, "complaints"), praise: topicShares(feed, "praise"),
      reviews: feed.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    },
  };
}

/** The weekly report: the same numbers as the dashboard showed on the last day of that week. */
export function buildWeek(all: Review[], { week, property }: { week?: string; property: string }, today: string) {
  const current = mondayOf(today);
  const from = isDate(week) && mondayOf(week) <= current ? mondayOf(week) : addDays(current, -7);
  const finished = from < current;
  const to = finished ? addDays(from, 6) : today;
  const filters = parseFilters({ range: "this", property }, to);
  const r = buildReport(all.filter((x) => x.date <= to), filters, to);
  return { ...r, from, to, finished, urgent: r.urgent.filter((x) => x.date >= from) };
}
