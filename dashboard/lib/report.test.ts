import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, buildReport, mondayOf, parseFilters, type Review } from "./report.ts";

const TODAY = "2026-12-26"; // a Saturday
let id = 0;
const review = (date: string, score: number, extra: Partial<Review> = {}): Review => ({
  id: String(++id).padStart(4, "0"), property: "chateau-de-venus", date, score, title: "", liked: "", disliked: "",
  room: "", nights: null, stayMonth: "", traveller: "", country: "", praise: [], complaints: [], ...extra,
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
