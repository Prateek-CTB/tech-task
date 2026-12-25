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
  assert.equal(r.attention!.slug, "chateau-de-venus");
  assert.equal(report([review("2026-12-10", 1)]).attention, null);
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
