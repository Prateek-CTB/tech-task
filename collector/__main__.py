"""Command line: python -m collector setup|collect|import|export|classify|status."""
import argparse
import logging
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta

from . import booking, store, topics


def cmd_collect(args) -> int:
    cutoff = (datetime.now(store.SYDNEY).date() - timedelta(weeks=args.weeks)).isoformat()
    chosen = args.property or list(store.PROPERTIES)
    store.connect().close()  # create the tables once, before the workers start
    failures = 0
    # Two properties at a time: quicker, while staying light on the site.
    with ThreadPoolExecutor(max_workers=2) as pool:
        started = time.time()
        jobs = {pool.submit(booking.collect_property, prop, cutoff): prop for prop in chosen}
        for job in as_completed(jobs):
            name = store.PROPERTIES[jobs[job]]
            try:
                r = job.result()
                logging.info("%s: %d new reviews (%d read, %d rejected) after %ds",
                             name, r["added"], r["seen"], r["rejected"], time.time() - started)
            except Exception as e:  # one property failing must not stop the others
                failures += 1
                logging.error("%s: FAILED - %s", name, e)
    topics.classify_all(store.connect())
    return 1 if failures else 0


def cmd_import(args) -> int:
    db = store.connect()
    result = store.import_file(db, args.file)
    answers = topics.import_answers(db, args.file)
    if answers:
        logging.info("%d of Gemini's saved answers loaded", answers)
    topics.classify_all(db)
    logging.info("%d rows read, %d new reviews added, %d rejected",
                 result["rows"], result["added"], len(result["errors"]))
    for error in result["errors"][:20]:
        logging.warning(error)
    return 1 if result["errors"] else 0


def cmd_export(args) -> int:
    db = store.connect()
    logging.info("%d reviews written to %s", store.export_file(db, args.file), args.file)
    logging.info("%d of Gemini's answers written next to it", topics.export_answers(db, args.file))
    return 0


def cmd_classify(_args) -> int:
    logging.info("%d topics found", topics.classify_all(store.connect()))
    return 0


def cmd_status(_args) -> int:
    db = store.connect()
    for slug, name in store.PROPERTIES.items():
        r = db.execute("SELECT COUNT(*) n, MIN(review_date) a, MAX(review_date) b, ROUND(AVG(score),2) s, "
                       "SUM(score<7) neg FROM reviews WHERE property=?", (slug,)).fetchone()
        run = db.execute("SELECT * FROM runs WHERE property=? ORDER BY id DESC", (slug,)).fetchone()
        print(f"{name}: {r['n']} reviews, {r['a']} to {r['b']}, average {r['s']}, {r['neg'] or 0} below 7")
        if run:
            print(f"   last run {run['started_at']}: {run['status']}, {run['added']} added"
                  f", Booking.com shows {run['official_score']} from {run['official_count']}"
                  + (f", error: {run['error']}" if run["error"] else ""))
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(prog="python -m collector")
    commands = parser.add_subparsers(required=True)
    p = commands.add_parser("setup", help="download the background browser")
    p.set_defaults(run=lambda _args: booking.install_browser() or 0)
    p = commands.add_parser("collect", help="fetch new reviews")
    p.add_argument("--weeks", type=int, default=26, help="how far back to go on the first run (default 26)")
    p.add_argument("--property", action="append", choices=store.PROPERTIES, help="only this property; repeatable")
    p.set_defaults(run=cmd_collect)
    p = commands.add_parser("import", help="load reviews from a CSV or JSON file")
    p.add_argument("file")
    p.set_defaults(run=cmd_import)
    p = commands.add_parser("export", help="write all reviews to a CSV file")
    p.add_argument("file")
    p.set_defaults(run=cmd_export)
    p = commands.add_parser("classify", help="regroup reviews into topics after changing the keywords")
    p.set_defaults(run=cmd_classify)
    p = commands.add_parser("status", help="show what has been collected")
    p.set_defaults(run=cmd_status)
    args = parser.parse_args()

    store.DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    handlers = [logging.FileHandler(store.DB_PATH.parent / "collector.log", encoding="utf-8")]
    if sys.stderr:  # absent when run by pythonw in the background
        handlers.append(logging.StreamHandler())
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", handlers=handlers)
    try:
        return args.run(args)
    except (booking.CollectionError, OSError) as e:
        logging.error("%s", e)
        return 1


if __name__ == "__main__":
    sys.exit(main())
