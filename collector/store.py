"""Review validation, de-duplication and SQLite storage."""
import csv
import hashlib
import json
import re
import sqlite3
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = ROOT / "data" / "reviews.db"
SYDNEY = ZoneInfo("Australia/Sydney")

# slug on Booking.com -> name shown to staff
PROPERTIES = {
    "olympic-paddington": "Olympic Hotel Paddington",
    "venus-potts-point-sydney": "Potts Point",
    "venus-surry-hills": "Central Sydney",
    "chateau-de-venus": "Darling Harbour",
}

FIELDS = ["property", "review_date", "score", "title", "liked", "disliked",
          "room_type", "nights", "stay_month", "traveller_type", "country"]

SCHEMA = """
CREATE TABLE IF NOT EXISTS runs (
    id INTEGER PRIMARY KEY,
    property TEXT NOT NULL,
    source TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    status TEXT NOT NULL DEFAULT 'running',  -- running | ok | failed
    cutoff TEXT,
    pages INTEGER NOT NULL DEFAULT 0,
    added INTEGER NOT NULL DEFAULT 0,
    rejected INTEGER NOT NULL DEFAULT 0,
    official_score REAL,
    official_count INTEGER,
    category_scores TEXT,
    error TEXT
);
CREATE TABLE IF NOT EXISTS reviews (
    fingerprint TEXT PRIMARY KEY,
    property TEXT NOT NULL,
    review_date TEXT NOT NULL,
    score REAL NOT NULL CHECK (score BETWEEN 1 AND 10),
    title TEXT, liked TEXT, disliked TEXT,
    room_type TEXT, nights INTEGER, stay_month TEXT,
    traveller_type TEXT, country TEXT,
    source TEXT NOT NULL,
    first_seen_at TEXT NOT NULL,
    run_id INTEGER NOT NULL REFERENCES runs(id)
);
CREATE INDEX IF NOT EXISTS reviews_by_property_date ON reviews (property, review_date);
"""


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def connect(path=DB_PATH) -> sqlite3.Connection:
    if str(path) != ":memory:":
        Path(path).parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=30)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA journal_mode=WAL")
    db.executescript(SCHEMA)
    return db


# ---------- validation ----------

def _text(value) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()


def parse_date(value) -> str:
    text = _text(value).removeprefix("Reviewed:").strip()
    for fmt in ("%Y-%m-%d", "%B %d, %Y", "%d %B %Y"):
        try:
            return datetime.strptime(text, fmt).date().isoformat()
        except ValueError:
            pass
    raise ValueError(f"unreadable date {text!r}")


def clean(raw: dict) -> dict:
    """Normalise one review. Raises ValueError if it can't be trusted."""
    if raw.get("property") not in PROPERTIES:
        raise ValueError(f"unknown property {raw.get('property')!r}")
    review = {field: _text(raw.get(field)) for field in FIELDS}
    review["review_date"] = parse_date(raw.get("review_date"))
    if date.fromisoformat(review["review_date"]) > datetime.now(SYDNEY).date() + timedelta(days=1):
        raise ValueError(f"date in the future {review['review_date']}")
    try:
        review["score"] = float(raw.get("score"))
    except (TypeError, ValueError):
        raise ValueError(f"unreadable score {raw.get('score')!r}") from None
    if not 1 <= review["score"] <= 10:
        raise ValueError(f"score out of range {review['score']}")
    nights = re.search(r"\d+", review["nights"])
    review["nights"] = int(nights.group()) if nights else None
    return review


# ---------- de-duplication ----------

def fingerprints(batch: list[dict]) -> list[str]:
    """Booking.com shows no review ID, so identify a review by its contents.

    Identical reviews on the same page are numbered, so two guests who both left
    a bare "8" on the same day are both kept.
    """
    seen, result = Counter(), []
    for review in batch:
        key = json.dumps([review[f] for f in FIELDS], ensure_ascii=False)
        seen[key] += 1
        result.append(hashlib.sha256(f"{key}#{seen[key]}".encode()).hexdigest())
    return result


# ---------- runs and reviews ----------

def start_run(db, prop: str, source: str, cutoff: str | None = None) -> int:
    with db:
        return db.execute(
            "INSERT INTO runs (property, source, started_at, cutoff) VALUES (?,?,?,?)",
            (prop, source, now(), cutoff)).lastrowid


def finish_run(db, run_id: int, status: str, error: str | None = None) -> None:
    with db:
        db.execute("UPDATE runs SET status=?, error=?, finished_at=? WHERE id=?",
                   (status, error, now(), run_id))


def record_official(db, run_id: int, official: dict) -> None:
    with db:
        db.execute("UPDATE runs SET official_score=?, official_count=?, category_scores=? WHERE id=?",
                   (official.get("score"), official.get("count"),
                    json.dumps(official.get("categories") or {}), run_id))


def has_full_history(db, prop: str, cutoff: str) -> bool:
    """True if an earlier successful run already reached back to this cutoff."""
    return db.execute(
        "SELECT 1 FROM runs WHERE property=? AND source='booking.com' AND status='ok' AND cutoff<=?",
        (prop, cutoff)).fetchone() is not None


def save_page(db, run_id: int, batch: list[dict], source: str) -> tuple[int, int]:
    """Save one page. Returns (new reviews, reviews confirmed by an earlier successful run).

    Reviews left by a failed run don't count as confirmed: there may be a gap
    behind them, so the collector must read past them.
    """
    added = confirmed = 0
    with db:
        for mark, review in zip(fingerprints(batch), batch):
            row = db.execute("SELECT r.run_id, runs.status, runs.source FROM reviews r "
                             "JOIN runs ON runs.id=r.run_id WHERE fingerprint=?", (mark,)).fetchone()
            if row is None:
                columns = ["fingerprint", *FIELDS, "source", "first_seen_at", "run_id"]
                db.execute(
                    f"INSERT INTO reviews ({','.join(columns)}) VALUES ({','.join('?' * len(columns))})",
                    [mark, *(review[f] for f in FIELDS), source, now(), run_id])
                added += 1
            elif row["status"] == "ok" and row["source"] == "booking.com":
                confirmed += 1
            else:
                db.execute("UPDATE reviews SET run_id=? WHERE fingerprint=?", (run_id, mark))
        db.execute("UPDATE runs SET pages=pages+1, added=added+? WHERE id=?", (added, run_id))
    return added, confirmed


def add_rejected(db, run_id: int, count: int) -> None:
    with db:
        db.execute("UPDATE runs SET rejected=rejected+? WHERE id=?", (count, run_id))


# ---------- files ----------

def checks_file(path) -> Path:
    """Kept next to the exported reviews: when each property was last checked, and Booking.com's own score then."""
    return Path(path).with_suffix(".checks.json")


def read_checks(path) -> dict:
    """The usable entries of a checks file, by property."""
    try:
        data = json.loads(checks_file(path).read_text(encoding="utf-8"))
        return {prop: (datetime.fromisoformat(c["checked"]).isoformat(), float(c["score"]), int(c["count"]))
                for prop, c in data.items()}
    except (OSError, ValueError, LookupError, TypeError, AttributeError):
        return {}


def import_file(db, path) -> dict:
    """Load reviews from CSV or JSON through the same checks as the collector."""
    path = Path(path)
    with open(path, encoding="utf-8-sig", newline="") as f:
        rows = json.load(f) if path.suffix.lower() == ".json" else list(csv.DictReader(f))
    names = {name.lower(): slug for slug, name in PROPERTIES.items()}
    by_property, errors = {}, []
    for number, row in enumerate(rows, 1):
        try:
            prop = _text(row.get("property"))
            review = clean({**row, "property": names.get(prop.lower(), prop)})
            by_property.setdefault(review["property"], []).append(review)
        except ValueError as e:
            errors.append(f"row {number}: {e}")
    added = 0
    checks = read_checks(path)
    for prop, batch in by_property.items():
        run_id = start_run(db, prop, "import")
        added += save_page(db, run_id, batch, "import")[0]
        finish_run(db, run_id, "ok")
        if prop in checks:
            with db:
                db.execute("UPDATE runs SET finished_at=?, official_score=?, official_count=? WHERE id=?",
                           (*checks[prop], run_id))
    return {"rows": len(rows), "added": added, "errors": errors}


def export_file(db, path) -> int:
    rows = db.execute(f"SELECT {','.join(FIELDS)} FROM reviews ORDER BY review_date DESC, property, fingerprint")
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    count = 0
    with open(path, "w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(FIELDS)
        for row in rows:
            writer.writerow(tuple(row))
            count += 1
    checks = {r["property"]: {"checked": r["finished_at"], "score": r["official_score"], "count": r["official_count"]}
              for r in db.execute("SELECT * FROM runs WHERE status='ok' AND official_score IS NOT NULL "
                                  "AND official_count IS NOT NULL ORDER BY finished_at")}
    if checks:
        checks_file(path).write_text(json.dumps(checks, indent=2) + "\n", encoding="utf-8", newline="\n")
    return count
