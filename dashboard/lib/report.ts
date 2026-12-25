// Turns stored reviews into the numbers shown on the dashboard. No database or UI code here.

export const PROPERTIES: Record<string, string> = {
  "olympic-paddington": "Olympic Hotel Paddington",
  "venus-potts-point-sydney": "Potts Point",
  "venus-surry-hills": "Central Sydney",
  "chateau-de-venus": "Darling Harbour",
};

export const TOPICS = [
  "Cleanliness", "Check-in", "Staff", "Noise", "Facilities", "Location", "Room condition", "Value for money",
];

export const NEGATIVE_BELOW = 7;
/** Below this many reviews an average can swing on one or two guests, so it is shown without judgement. */
export const FEW_REVIEWS = 10;
/** A property needs this many reviews in 4 weeks before it is called the lowest rated. */
const ENOUGH_TO_RANK = 5;
export const PAGE_SIZE = 10;

export type Review = {
  id: string; property: string; date: string; score: number; title: string; liked: string; disliked: string;
  room: string; nights: number | null; stayMonth: string; traveller: string; country: string;
  praise: string[]; complaints: string[];
};

export type Summary = { count: number; average: number | null; negative: number };

export type Filters = {
  range: "4" | "12" | "26" | "custom"; from: string; to: string; property: string;
  mood: "all" | "positive" | "negative"; topic: string; page: number;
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
  const range = (["4", "12", "26", "custom"] as const).find((r) => r === get("range")) ?? "12";
  let to = today;
  let from = addDays(mondayOf(today), -7 * ((range === "custom" ? 12 : Number(range)) - 1));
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
    topic: TOPICS.includes(topic) ? topic : "",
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

/**
 * Topic shares. Complaints are counted among negative reviews that say what went wrong, because
 * about half of all reviews are a score with no comment and can't mention any topic.
 */
export function topicShares(reviews: Review[], kind: "complaints" | "praise") {
  const base = kind === "complaints"
    ? reviews.filter((r) => r.score < NEGATIVE_BELOW && says(r.disliked))
    : reviews.filter((r) => says(r.liked));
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

export function buildReport(all: Review[], filters: Filters, today: string) {
  const monday = mondayOf(today);
  const thisWeek = between(all, monday, today);
  const lastWeek = between(all, addDays(monday, -7), addDays(monday, -1));
  const fourWeeks = between(all, addDays(monday, -21), today);
  const of = (list: Review[], slug: string) => list.filter((r) => r.property === slug);

  const properties = Object.entries(PROPERTIES).map(([slug, name]) => ({
    slug, name,
    thisWeek: summarise(of(thisWeek, slug)),
    lastWeek: summarise(of(lastWeek, slug)),
    fourWeeks: summarise(of(fourWeeks, slug)),
  }));

  const lowest = properties
    .filter((p) => p.fourWeeks.count >= ENOUGH_TO_RANK)
    .sort((a, b) => a.fourWeeks.average! - b.fourWeeks.average!)[0];
  const topComplaint = (list: Review[]) => {
    const { total, topics } = topicShares(list, "complaints");
    return topics[0].count ? { ...topics[0], total } : null;
  };

  const period = between(all, filters.from, filters.to);
  const scoped = filters.property ? of(period, filters.property) : period;
  const kindMatches = (r: Review) => !filters.topic
    || (filters.mood !== "positive" && r.complaints.includes(filters.topic))
    || (filters.mood !== "negative" && r.praise.includes(filters.topic));
  const feed = scoped
    .filter((r) => filters.mood === "all" || (r.score < NEGATIVE_BELOW) === (filters.mood === "negative"))
    .filter(kindMatches)
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  const pages = Math.max(1, Math.ceil(feed.length / PAGE_SIZE));
  const page = Math.min(filters.page, pages);

  return {
    monday,
    thisWeek: summarise(thisWeek),
    lastWeek: summarise(lastWeek),
    fourWeeks: summarise(fourWeeks),
    properties,
    attention: lowest ? { ...lowest, complaint: topComplaint(of(fourWeeks, lowest.slug)) } : null,
    period: summarise(scoped),
    breakdown: properties.map(({ slug, name }) => ({
      slug, name, ...summarise(of(period, slug)), complaint: topComplaint(of(period, slug)),
    })),
    weeks: weekly(scoped, filters.from, filters.to),
    complaints: topicShares(scoped, "complaints"),
    praise: topicShares(scoped, "praise"),
    feed: { total: feed.length, page, pages, reviews: feed.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) },
  };
}
