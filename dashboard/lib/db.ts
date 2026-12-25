import { existsSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Review } from "./report";

const DB_PATH = process.env.REVIEWS_DB ?? path.join(/* turbopackIgnore: true */ process.cwd(), "..", "data", "reviews.db");

export type Update = {
  property: string; lastSuccess: string | null; lastFailed: boolean;
  officialScore: number | null; officialCount: number | null;
};

/** Reads everything the dashboard needs, or null if nothing has been collected yet. */
export function loadData(): { reviews: Review[]; updates: Update[] } | null {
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
    const reviews = db.prepare("SELECT * FROM reviews").all().map((r): Review => ({
      id: String(r.fingerprint), property: String(r.property), date: String(r.review_date), score: Number(r.score),
      title: String(r.title ?? ""), liked: String(r.liked ?? ""), disliked: String(r.disliked ?? ""),
      room: String(r.room_type ?? ""), nights: r.nights === null ? null : Number(r.nights),
      stayMonth: String(r.stay_month ?? ""), traveller: String(r.traveller_type ?? ""),
      country: String(r.country ?? ""),
      ...(topics.get(String(r.fingerprint)) ?? { praise: [], complaints: [] }),
    }));
    const updates = db.prepare(`
      SELECT property,
        MAX(CASE WHEN status = 'ok' THEN finished_at END) AS last_success,
        (SELECT status FROM runs x WHERE x.property = runs.property AND x.source = 'booking.com'
           AND x.finished_at IS NOT NULL ORDER BY id DESC LIMIT 1) AS last_status,
        (SELECT official_score FROM runs x WHERE x.property = runs.property
           AND x.official_score IS NOT NULL ORDER BY id DESC LIMIT 1) AS official_score,
        (SELECT official_count FROM runs x WHERE x.property = runs.property
           AND x.official_count IS NOT NULL ORDER BY id DESC LIMIT 1) AS official_count
      FROM runs WHERE source = 'booking.com' GROUP BY property`).all().map((r): Update => ({
      property: String(r.property),
      lastSuccess: r.last_success === null ? null : String(r.last_success),
      lastFailed: r.last_status === "failed",
      officialScore: r.official_score === null ? null : Number(r.official_score),
      officialCount: r.official_count === null ? null : Number(r.official_count),
    }));
    return { reviews, updates };
  } finally {
    db.close();
  }
}
