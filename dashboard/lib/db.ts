import { existsSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { cache } from "react";
import type { Review } from "./report";

const DB_PATH = process.env.REVIEWS_DB ?? path.join(/* turbopackIgnore: true */ process.cwd(), "..", "data", "reviews.db");

export type Update = {
  property: string; lastSuccess: string | null; lastFailed: boolean;
  officialScore: number | null; officialCount: number | null;
};

export type Run = {
  id: number; property: string; source: string; finishedAt: string | null; status: string; added: number; rejected: number;
};

/** How the last run with Gemini went, and how many reviews it still has to do. */
export type AiStatus = { finishedAt: string; toGroup: number; toTranslate: number; problem: string };

export type Data = {
  reviews: Review[]; updates: Update[]; runs: Run[]; ai: AiStatus | null;
  /** True online, where reviews were synced beforehand. It never updates itself, so it shouldn't warn about that. */
  fixed: boolean;
};

/** Reads everything the dashboard needs, once per page view, or returns null if nothing has been collected yet. */
export const loadData = cache((): Data | null => {
  if (!existsSync(/* turbopackIgnore: true */ DB_PATH)) return null;
  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  try {
    const topics = new Map<string, { praise: string[]; complaints: string[] }>();
    const hasTopics = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'review_topics'").get();
    for (const row of hasTopics ? db.prepare("SELECT * FROM review_topics").all() : []) {
      const entry = topics.get(String(row.fingerprint)) ?? { praise: [], complaints: [] };
      (row.kind === "praise" ? entry.praise : entry.complaints).push(String(row.topic));
      topics.set(String(row.fingerprint), entry);
    }
    const translations = new Map<string, Review["translation"]>();
    const hasTranslations = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'translations'").get();
    for (const row of hasTranslations ? db.prepare("SELECT * FROM translations").all() : []) {
      translations.set(String(row.fingerprint), {
        language: String(row.language), title: String(row.title), liked: String(row.liked), disliked: String(row.disliked),
      });
    }
    const problems = new Map<string, Record<string, string>>();
    const hasProblems = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'review_problems'").get();
    for (const row of hasProblems ? db.prepare("SELECT * FROM review_problems").all() : []) {
      problems.set(String(row.fingerprint), { ...problems.get(String(row.fingerprint)), [String(row.problem)]: String(row.excerpt) });
    }
    const reviews = db.prepare("SELECT * FROM reviews").all().map((r): Review => ({
      id: String(r.fingerprint), property: String(r.property), date: String(r.review_date), score: Number(r.score),
      title: String(r.title ?? ""), liked: String(r.liked ?? ""), disliked: String(r.disliked ?? ""),
      room: String(r.room_type ?? ""), nights: r.nights === null ? null : Number(r.nights),
      stayMonth: String(r.stay_month ?? ""), traveller: String(r.traveller_type ?? ""),
      country: String(r.country ?? ""),
      ...(topics.get(String(r.fingerprint)) ?? { praise: [], complaints: [] }),
      problems: Object.keys(problems.get(String(r.fingerprint)) ?? {}), excerpts: problems.get(String(r.fingerprint)) ?? {},
      translation: translations.get(String(r.fingerprint)),
    }));
    const updates = db.prepare(`
      SELECT property,
        MAX(CASE WHEN status = 'ok' THEN finished_at END) AS last_success,
        (SELECT status FROM runs x WHERE x.property = runs.property AND x.source = 'booking.com'
           AND x.finished_at IS NOT NULL ORDER BY id DESC LIMIT 1) AS last_status,
        (SELECT official_score FROM runs x WHERE x.property = runs.property
           AND x.official_score IS NOT NULL ORDER BY finished_at DESC LIMIT 1) AS official_score,
        (SELECT official_count FROM runs x WHERE x.property = runs.property
           AND x.official_count IS NOT NULL ORDER BY finished_at DESC LIMIT 1) AS official_count
      -- An imported file has Booking.com's score when it says when Booking.com was last checked.
      FROM runs WHERE source = 'booking.com' OR official_score IS NOT NULL GROUP BY property`).all().map((r): Update => ({
      property: String(r.property),
      lastSuccess: r.last_success === null ? null : String(r.last_success),
      lastFailed: r.last_status === "failed",
      officialScore: r.official_score === null ? null : Number(r.official_score),
      officialCount: r.official_count === null ? null : Number(r.official_count),
    }));
    const runs = db.prepare("SELECT * FROM runs ORDER BY id DESC LIMIT 8").all().map((r): Run => ({
      id: Number(r.id), property: String(r.property), source: String(r.source), status: String(r.status),
      finishedAt: r.finished_at === null ? null : String(r.finished_at), added: Number(r.added), rejected: Number(r.rejected),
    }));
    const hasStatus = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'ai_status'").get();
    const s = hasStatus ? db.prepare("SELECT * FROM ai_status").get() : undefined;
    const ai = s ? { finishedAt: String(s.finished_at), toGroup: Number(s.to_group), toTranslate: Number(s.to_translate),
      problem: String(s.problem) } : null;
    return { reviews, updates, runs, ai, fixed: process.env.FIXED_DATA === "1" };
  } finally {
    db.close();
  }
});
