import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, alert, buildReport, buildWeek, mondayOf, parseFilters, type Review } from "./report.ts";

const TODAY = "2026-12-26"; // a Saturday
let id = 0;
const review = (date: string, score: number, extra: Partial<Review> = {}): Review => ({
  id: String(++id).padStart(4, "0"), property: "chateau-de-venus", date, score, title: "", liked: "", disliked: "",
  room: "", nights: null, stayMonth: "", traveller: "", country: "", praise: [], complaints: [], problems: [], ...extra,
});
const report = (reviews: Review[], params = {}) => buildReport(reviews, parseFilters(params, TODAY), TODAY);

test("weeks run Monday to Sunday", () => {
  assert.equal(mondayOf("2026-12-26"), "2026-12-21");
  assert.equal(mondayOf("2026-12-21"), "2026-12-21");
  assert.equal(mondayOf("2026-12-27"), "2026-12-21");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
});

test("this week is compared with the previous full week", () => {
  const r = report([review("2026-12-21", 8), review("2026-12-26", 4), review("2026-12-20", 9), review("2026-12-14", 7),
    review("2026-12-13", 1)]);
  assert.deepEqual([r.thisWeek.average, r.thisWeek.count], [6, 2]);
  assert.deepEqual([r.lastWeek.average, r.lastWeek.count], [8, 2]);
});

test("a week without reviews has no average, not zero", () => {
  const r = report([review("2026-12-01", 8)]);
  assert.equal(r.thisWeek.average, null);
  assert.equal(r.weeks.at(-1)!.average, null);
});

test("complaint share ignores negative reviews without a real comment", () => {
  const dirty = { disliked: "Dirty", complaints: ["Cleanliness"] };
  const r = report([review("2026-12-22", 3, dirty), review("2026-12-22", 5, { disliked: "Hot" }), review("2026-12-22", 2),
    review("2026-12-22", 4, { disliked: "Nothing really." }), review("2026-12-22", 9, dirty)]);
  assert.equal(r.complaints.total, 2);
  assert.equal(r.complaints.unmatched, 1);
  assert.deepEqual(r.complaints.topics[0], { topic: "Cleanliness", count: 1, share: 0.5 });
});

test("7 is positive and 6.9 is negative", () => {
  assert.equal(report([review("2026-12-22", 7), review("2026-12-22", 6.9)]).thisWeek.negative, 1);
});

test("attention goes to the lowest property that has enough reviews", () => {
  const many = Array.from({ length: 5 }, () => review("2026-12-10", 5));
  const r = report([...many, review("2026-12-10", 1, { property: "venus-surry-hills" })]);
  assert.equal(r.lowest!.slug, "chateau-de-venus");
  assert.equal(report([review("2026-12-10", 1)]).lowest, null);
});

test("filters narrow the feed, and paging stays in range", () => {
  const list = [...Array.from({ length: 12 }, () => review("2026-12-10", 8)),
    review("2026-12-10", 3, { property: "venus-surry-hills", complaints: ["Noise"] })];
  assert.equal(report(list, { page: "99" }).feed.page, 2);
  assert.equal(report(list, { mood: "negative", topic: "Noise" }).feed.total, 1);
  assert.equal(report(list, { property: "chateau-de-venus" }).feed.total, 12);
  assert.equal(report(list, { range: "custom", from: "2026-12-11", to: "2026-12-20" }).feed.total, 0);
});

test("bad or reversed filter values are handled", () => {
  const f = parseFilters({ range: "x", property: "x", topic: "x", mood: "x", page: "-3" }, TODAY);
  assert.deepEqual([f.range, f.property, f.topic, f.mood, f.page], ["12", "", "", "all", 1]);
  const swapped = parseFilters({ range: "custom", from: "2026-12-20", to: "2026-12-01" }, TODAY);
  assert.deepEqual([swapped.from, swapped.to], ["2026-12-01", "2026-12-20"]);
});

test("a foreign \"nothing\" is not counted as a complaint once translated", () => {
  const nothing = { disliked: "Niente", translation: { language: "it", title: "", liked: "", disliked: "Nothing" } };
  const r = report([review("2026-12-22", 5, nothing), review("2026-12-22", 5, { disliked: "Dirty", complaints: ["Cleanliness"] })]);
  assert.equal(r.complaints.total, 1);
});

test("4 weeks are compared with the same days of the 4 weeks before", () => {
  // Today is the Saturday of the 4th week, so the comparison stops at the Saturday 4 weeks earlier.
  const r = report([review("2026-12-26", 6), review("2026-11-30", 6), review("2026-11-28", 9), review("2026-11-29", 1),
    review("2026-11-02", 9), review("2026-11-01", 1)]);
  assert.deepEqual([r.fourWeeks.count, r.fourWeeks.average], [2, 6]);
  assert.deepEqual([r.previousFour.count, r.previousFour.average], [2, 9]);
});

test("choosing a property narrows the headline figures but not the comparison", () => {
  const list = [review("2026-12-22", 9), review("2026-12-22", 3, { property: "venus-surry-hills" })];
  const r = report(list, { property: "venus-surry-hills" });
  assert.equal(r.thisWeek.average, 3);
  assert.equal(r.properties.filter((p) => p.thisWeek.count === 1).length, 2);
});

test("scores are spread over 1 to 10, highest first", () => {
  const { spread } = report([review("2026-12-22", 10), review("2026-12-22", 7.9), review("2026-12-22", 7), review("2026-12-22", 6.9)]);
  assert.deepEqual(spread.map((s) => s.score), [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
  assert.deepEqual(spread.map((s) => s.count), [1, 0, 0, 2, 1, 0, 0, 0, 0, 0]);
});

const complaint = (date: string, text: string, topics: string[], extra = {}) =>
  review(date, 3, { disliked: text, complaints: topics, ...extra });

test("the main issue at a property needs three guests, and counts recent weeks", () => {
  const two = [complaint("2026-12-22", "Dirty", ["Cleanliness"]), complaint("2026-11-10", "Dirty", ["Cleanliness"])];
  assert.deepEqual(report(two).issues, []);
  const [issue] = report([...two, complaint("2026-12-10", "Dirty floor", ["Cleanliness"]), complaint("2026-12-10", "Loud", ["Noise"])]).issues;
  assert.deepEqual([issue.topic, issue.count, issue.total, issue.recent, issue.before], ["Cleanliness", 3, 4, 2, 1]);
});

test("all properties show one issue each; one property shows several", () => {
  const list = [1, 2, 3].flatMap((n) => [complaint(`2026-12-0${n}`, "Dirty and loud", ["Cleanliness", "Noise"]),
    complaint(`2026-12-0${n}`, "Loud", ["Noise"], { property: "venus-surry-hills" })]);
  assert.equal(report(list).issues.length, 2);
  assert.equal(report(list, { property: "chateau-de-venus" }).issues.length, 2);
});

test("the issues raised most in the last 4 weeks come first", () => {
  const old = [1, 2, 3, 4].map((n) => complaint(`2026-10-1${n}`, "Dirty", ["Cleanliness"]));
  const recent = [1, 2, 3].map((n) => complaint(`2026-12-1${n}`, "Loud", ["Noise"]));
  assert.deepEqual(report([...old, ...recent], { property: "chateau-de-venus" }).issues.map((i) => i.topic), ["Noise", "Cleanliness"]);
});

test("a quote prefers the comment most clearly about the topic, in English", () => {
  const translated = { translation: { language: "it", title: "", liked: "", disliked: "The bathroom was filthy when we arrived and nobody came" } };
  const list = [complaint("2026-12-01", "Everything was wrong ".repeat(30), ["Cleanliness", "Noise", "Staff"]),
    complaint("2026-12-02", "Il bagno era sporco quando siamo arrivati e nessuno è venuto", ["Cleanliness"], translated),
    complaint("2026-12-03", "Bad", ["Cleanliness"])];
  const topic = report(list).topics.find((t) => t.topic === "Cleanliness")!;
  assert.equal(topic.quote!.text, translated.translation.disliked);
  const untranslated = report([{ ...list[1], translation: undefined }, list[2]]).topics.find((t) => t.topic === "Cleanliness")!;
  assert.equal(untranslated.quote!.text, "Bad"); // staff can read it
  const long = report([list[0]]).topics.find((t) => t.topic === "Noise")!.quote!.text;
  assert.ok(long.length <= 181 && long.endsWith("…"));
});

test("a topic is only compared with the period before when both have enough reviews", () => {
  const make = (date: string, n: number, dirty: number) => Array.from({ length: n }, (_, i) =>
    complaint(date, "Text", i < dirty ? ["Cleanliness"] : ["Noise"]));
  const topic = (list: Review[]) => report(list, { range: "4" }).topics.find((t) => t.topic === "Cleanliness")!;
  const enough = topic([...make("2026-12-10", 10, 6), ...make("2026-11-12", 10, 2), review("2026-10-01", 8)]);
  assert.deepEqual([enough.complaints.share, enough.previousShare], [0.6, 0.2]);
  assert.equal(topic([...make("2026-12-10", 10, 6), ...make("2026-11-12", 9, 2), review("2026-10-01", 8)]).previousShare, null);
  // Nothing was collected before the earlier period began, so it may be incomplete.
  assert.equal(topic([...make("2026-12-10", 10, 6), ...make("2026-11-12", 10, 2)]).previousShare, null);
});

test("search looks at the original and the translation, and results can be sorted by score", () => {
  const list = [review("2026-12-10", 8, { liked: "Great Breakfast" }), review("2026-12-11", 3, { disliked: "Colazione",
    translation: { language: "it", title: "", liked: "", disliked: "Breakfast" } }), review("2026-12-12", 9)];
  const scores = (params: object) => report(list, params).feed.reviews.map((r) => r.score);
  assert.deepEqual(scores({ q: " breakfast " }), [3, 8]);
  assert.deepEqual(scores({ q: "colazione" }), [3]);
  assert.deepEqual(scores({ sort: "highest" }), [9, 8, 3]);
  assert.deepEqual(scores({ sort: "lowest" }), [3, 8, 9]);
});

test("this week and last week are whole calendar weeks, with 12 weeks of trend behind them", () => {
  const now = parseFilters({ range: "this" }, TODAY);
  assert.deepEqual([now.range, now.from, now.to], ["this", "2026-12-21", "2026-12-26"]);
  const last = parseFilters({ range: "last" }, TODAY);
  assert.deepEqual([last.from, last.to], ["2026-12-14", "2026-12-20"]);
  const r = report([review("2026-12-15", 4), review("2026-12-22", 8), review("2026-11-10", 6)], { range: "last" });
  assert.equal(r.period.count, 1);
  assert.equal(r.weeks.length, 12);
  assert.equal(r.weeks.at(-1)!.week, "2026-12-14");
  assert.equal(r.weeks.reduce((n, w) => n + w.count, 0), 2);
});

test("complaints this week are compared with the same days last week", () => {
  const list = [...Array(10)].flatMap(() => [complaint("2026-12-22", "Dirty", ["Cleanliness"]), complaint("2026-12-15", "Loud", ["Noise"]),
    complaint("2026-12-20", "Dirty", ["Cleanliness"]), review("2026-11-01", 8)]); // a Sunday, which this week hasn't reached
  assert.equal(report(list, { range: "this" }).topics.find((t) => t.topic === "Cleanliness")!.previousShare, 0);
});

test("specific problems are counted among written complaints and open the same reviews", () => {
  const list = [
    complaint("2026-12-01", "Dirty shower", ["Cleanliness"], { problems: ["Bathrooms"] }),
    complaint("2026-12-02", "No air con", ["Facilities"], { problems: ["Air conditioning and heating"] }),
    complaint("2026-12-03", "Shower broken", ["Facilities"], { problems: ["Bathrooms"] }),
    review("2026-12-04", 9, { disliked: "Small shower", problems: ["Bathrooms"] }),
  ];
  const r = report(list);
  assert.deepEqual(r.facilities.slice(0, 2).map((p) => [p.problem, p.count]), [["Bathrooms", 2], ["Air conditioning and heating", 1]]);
  assert.ok(Math.abs(r.facilities[0].share - 2 / 3) < 1e-9);
  assert.equal(report(list, { topic: "Bathrooms", mood: "negative" }).feed.total, 2);
  assert.equal(report(list, { topic: "Bathrooms" }).feed.total, 3);
  assert.equal(report(list, { topic: "Bathrooms", mood: "positive" }).feed.total, 1);
});

test("an issue says what exactly is wrong", () => {
  const list = [1, 2, 3, 4].map((n) => complaint(`2026-12-0${n}`, "Bad", ["Facilities"], { problems: n < 4 ? ["Bathrooms"] : ["Wi-Fi"] }));
  assert.deepEqual(report(list).issues[0].details, [{ problem: "Bathrooms", count: 3 }]); // one mention isn't a pattern
});

test("urgent reviews cover 4 weeks, any score, newest first", () => {
  const list = [
    complaint("2026-12-01", "Cockroaches", ["Cleanliness"], { problems: ["Pests"] }),
    review("2026-12-08", 9, { disliked: "Walked in on us", problems: ["Locks and privacy", "Bathrooms"] }),
    complaint("2026-11-01", "Cockroaches", ["Cleanliness"], { problems: ["Pests"] }),
    complaint("2026-12-02", "Dirty shower", ["Cleanliness"], { problems: ["Bathrooms"] }),
    complaint("2026-12-03", "Stolen", [], { problems: ["Theft"], property: "venus-surry-hills" }),
  ];
  assert.deepEqual(report(list).urgent.map((r) => r.date), ["2026-12-08", "2026-12-03", "2026-12-01"]);
  assert.equal(report(list, { property: "chateau-de-venus" }).urgent.length, 2);
  assert.equal(report(list, { topic: "Urgent", range: "4" }).feed.total, 3); // the link shown next to them
});

test("a weekly report only knows what was known by the end of that week", () => {
  const list = [
    complaint("2026-12-08", "Dirty", ["Cleanliness"]), complaint("2026-12-15", "Loud", ["Noise"]), review("2026-12-20", 10),
    review("2026-12-21", 1, { disliked: "Later", complaints: ["Staff"], problems: ["Theft"] }),
  ];
  const w = buildWeek(list, { week: "2026-12-14", property: "" }, TODAY);
  assert.deepEqual([w.from, w.to, w.finished], ["2026-12-14", "2026-12-20", true]);
  assert.deepEqual([w.thisWeek.count, w.lastWeek.count, w.fourWeeks.count, w.urgent.length], [2, 1, 3, 0]);
  assert.deepEqual(w.written.map((r) => r.disliked), ["Loud"]);
});

test("the weekly report opens on the last finished week, and ignores bad weeks", () => {
  const week = (w?: string) => buildWeek([], { week: w, property: "" }, TODAY).from;
  assert.equal(week(), "2026-12-14");
  assert.equal(week("2026-12-02"), "2026-11-30"); // any day of a week will do
  assert.equal(week("2027-01-04"), "2026-12-14");
  assert.equal(week("rubbish"), "2026-12-14");
  const current = buildWeek([], { week: "2026-12-21", property: "" }, TODAY);
  assert.deepEqual([current.to, current.finished], ["2026-12-26", false]);
});

test("an urgent review quotes the most serious problem, not its opening words", () => {
  const r = review("2026-12-01", 1, { disliked: "Dirty. Cockroaches. A guest was assaulted.", problems: ["Pests", "Bathrooms", "Personal safety"],
    excerpts: { Pests: "…Cockroaches…", Bathrooms: "", "Personal safety": "…was assaulted." } });
  assert.deepEqual(alert(r), { problems: ["Personal safety", "Pests"], text: "…was assaulted." });
  assert.equal(alert({ ...r, excerpts: {} }).text, r.disliked);
  // The collector takes the quote from the translation when there is one.
  const translation = { language: "it", title: "", liked: "", disliked: "In English" };
  assert.equal(alert({ ...r, translation }).text, "…was assaulted.");
  assert.equal(alert({ ...r, translation, excerpts: {} }).text, "In English");
});

test("an issue isn't explained by problems from another topic", () => {
  const list = [1, 2, 3].map((n) => complaint(`2026-12-0${n}`, "Bad", ["Facilities"], { problems: ["Personal safety", "Wi-Fi"] }));
  assert.deepEqual(report(list).issues[0].details.map((d) => d.problem), ["Wi-Fi"]);
});
