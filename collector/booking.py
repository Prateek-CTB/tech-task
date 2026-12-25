"""Reads public reviews from Booking.com property pages with a background browser.

Obscura (https://github.com/h4ckf0r0day/obscura) runs without a window and is driven
through Playwright. The standard build is used, not the "stealth" one.
"""
import hashlib
import io
import json
import logging
import platform
import re
import socket
import subprocess
import tarfile
import time
import urllib.request
import zipfile
from contextlib import contextmanager

from bs4 import BeautifulSoup
from playwright.sync_api import Error as BrowserError
from playwright.sync_api import sync_playwright

from . import store

VERSION = "v0.2.9"
RELEASES = f"https://github.com/h4ckf0r0day/obscura/releases/download/{VERSION}/"
BUILDS = {  # (system, machine) -> (file, sha256)
    ("Windows", "AMD64"): ("obscura-x86_64-windows.zip",
                           "3f0b770e5eee4aa2f3de8c0fff871cab47f5ec3c315312f7659b420acc9554e9"),
    ("Linux", "x86_64"): ("obscura-x86_64-linux.tar.gz",
                          "c96b3997f6a9993b113d3f680d4c0799583dace51bc6329803b34d9ec9c71b25"),
    ("Linux", "aarch64"): ("obscura-aarch64-linux.tar.gz",
                           "ef709abd0ebe8f1c777c8bf6b143420a9469a4982e3426f3eb626adcf029a527"),
    ("Darwin", "arm64"): ("obscura-aarch64-macos.tar.gz",
                          "4b3dbc9326c935954c6e7f7f119d5e0919b7e9c8647e713f415b87bd036813ca"),
    ("Darwin", "x86_64"): ("obscura-x86_64-macos.tar.gz",
                           "0d5a69b6a6cdecb3632df354962fe539f51640b8e0b8f79476a9134ceab817ef"),
}
TOOL_DIR = store.ROOT / "tools" / f"obscura-{VERSION}"
PAGE_SIZE = 10
PAGE_PAUSE = 1.0  # seconds between review pages, to stay gentle on the site
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


class CollectionError(Exception):
    """The site didn't behave as expected; the message is safe to show to staff."""


# ---------- browser ----------

def browser_path():
    return next((p for p in TOOL_DIR.rglob("obscura*") if p.is_file() and p.stem == "obscura"), None)


def install_browser() -> None:
    if browser_path():
        return
    build = BUILDS.get((platform.system(), platform.machine()))
    if not build:
        raise CollectionError(f"No Obscura build for {platform.system()} {platform.machine()}")
    with urllib.request.urlopen(RELEASES + build[0], timeout=120) as response:
        data = response.read()
    if hashlib.sha256(data).hexdigest() != build[1]:
        raise CollectionError("Browser download failed its checksum, so it was not installed")
    TOOL_DIR.mkdir(parents=True, exist_ok=True)
    if build[0].endswith(".zip"):
        zipfile.ZipFile(io.BytesIO(data)).extractall(TOOL_DIR)
    else:
        tarfile.open(fileobj=io.BytesIO(data)).extractall(TOOL_DIR, filter="data")


@contextmanager
def open_page():
    exe = browser_path()
    if not exe:
        raise CollectionError("Browser not installed. Run: python -m collector setup")
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    server = subprocess.Popen([str(exe), "serve", "--port", str(port)], creationflags=NO_WINDOW,
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        endpoint = f"http://127.0.0.1:{port}"
        deadline = time.time() + 15
        while True:
            try:
                urllib.request.urlopen(f"{endpoint}/json/version", timeout=1).close()
                break
            except OSError:
                if time.time() > deadline:
                    raise CollectionError("The background browser didn't start") from None
                time.sleep(0.2)
        with sync_playwright() as p:
            browser = p.chromium.connect_over_cdp(endpoint, timeout=15000)
            context = browser.contexts[0] if browser.contexts else browser.new_context()
            yield context.new_page()
    finally:
        server.terminate()
        try:
            server.wait(5)
        except subprocess.TimeoutExpired:
            server.kill()


# ---------- parsing ----------

def parse_cards(html: str, prop: str) -> tuple[list[dict], list[str]]:
    """Turn review cards into clean reviews, plus the reasons any were rejected."""
    good, bad = [], []
    for card in BeautifulSoup(html, "html.parser").select('[data-testid="review-card"]'):
        def text(name):
            node = card.select_one(f'[data-testid="{name}"]')
            return node.get_text(" ", strip=True) if node else ""
        score = re.search(r"Scored\s+(\d+(?:\.\d+)?)", text("review-score"))
        country = card.select_one('[data-testid="review-avatar"] h4')
        country = country.parent.find_next_sibling() if country else None
        try:
            good.append(store.clean({
                "property": prop,
                "review_date": text("review-date"),
                "score": score.group(1) if score else None,
                "title": text("review-title"),
                "liked": text("review-positive-text"),
                "disliked": text("review-negative-text"),
                "room_type": text("review-room-name"),
                "nights": text("review-num-nights"),
                "stay_month": text("review-stay-date"),
                "traveller_type": text("review-traveler-type"),
                "country": country.get_text(" ", strip=True) if country else "",
            }))
        except ValueError as e:
            bad.append(str(e))
    return good, bad


def parse_official(html: str) -> dict:
    """Overall score, review count and category scores that Booking.com publishes."""
    result = {}
    for script in BeautifulSoup(html, "html.parser").find_all("script", type="application/ld+json"):
        try:
            data = json.loads(script.string or "")
        except ValueError:
            continue
        rating = data.get("aggregateRating") if isinstance(data, dict) else None
        if rating:
            result = {"score": float(rating["ratingValue"]), "count": int(rating["reviewCount"])}
    result["categories"] = {
        name: round(float(value), 2) for name, value in re.findall(
            r'"__typename":"RatingScore","name":"hotel_\w+","translation":"([^"]+)","value":([\d.]+)', html)}
    return result


# ---------- navigation ----------

# Booking.com's page abandons its review request after about two seconds and then shows "No reviews
# match your filters". This slower browser often needs longer, so let those requests finish. Also note
# which slice of the list was last received, to prove each page is the one we asked for.
LET_REVIEWS_FINISH = """(() => { const original = window.fetch;
  window.fetch = async function (target, options) {
    const url = String((target && target.url) || target);
    if (!url.includes('/graphql')) return original.apply(this, arguments);
    let body = options && options.body;
    if (!body && target && target.clone) body = await target.clone().text();
    if (typeof body !== 'string' || !/"operationName":\\s*"ReviewList"/.test(body)) return original.apply(this, arguments);
    const from = options && options.headers ? options : target;
    const response = await original.call(this, url, {method: 'POST', headers: from.headers, body, credentials: 'include'});
    const query = JSON.parse(body), input = (Array.isArray(query) ? query[0] : query).variables.input;
    window.__reviewSlice = {skip: input.skip, sort: input.sorter};
    return response;
  }; })()"""

LIST_STATE = """() => { const cards = [...document.querySelectorAll('[data-testid="review-card"]')];
  const current = document.querySelector('button[aria-current]'), sort = document.querySelector('#reviewListSorters');
  const filters = ['customerType', 'scoreRange', 'languages', 'timeOfYear'].map(n => document.querySelector(`select[name="${n}"]`));
  return {text: cards.map(e => ['date', 'score', 'room-name', 'stay-date', 'title'].map(
      n => (e.querySelector(`[data-testid="review-${n}"]`) || {}).textContent).join('~')).join('|'),
    page: current ? parseInt(current.textContent) : 1, sort: sort ? sort.value : '',
    slice: window.__reviewSlice || {},
    filtered: filters.some(f => f && !['', '0', 'ALL'].includes(f.value))}; }"""
CARDS_HTML = """() => [...document.querySelectorAll('[data-testid="review-card"]')].map(e => e.outerHTML).join('')"""
OPEN_REVIEWS = """() => { const e = document.querySelector('[data-testid="fr-read-all-reviews"]');
  if (!e) return false; e.click(); return true; }"""
SORT_NEWEST = """() => { const s = document.querySelector('#reviewListSorters'); if (!s) return false;
  s.value = 'NEWEST_FIRST'; s.dispatchEvent(new Event('change', {bubbles: true}));
  return s.value === 'NEWEST_FIRST'; }"""
SHOW_ALL = """() => { const e = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Show all reviews');
  if (e) e.click(); return !!e; }"""
HAS_NEXT = """() => { const e = document.querySelector('button[aria-label="Next page"]'); return !!e && !e.disabled; }"""
NEXT_PAGE = """() => { const e = document.querySelector('button[aria-label="Next page"]');
  if (!e || e.disabled) return false; e.click(); return true; }"""


def wait_for(page, script, accept=bool, seconds=20):
    """Poll the page until the result is accepted. Returns None on timeout."""
    deadline = time.time() + seconds
    while time.time() < deadline:
        try:
            value = page.evaluate(script)
            if accept(value):
                return value
        except BrowserError:
            pass  # the page navigates once during Booking.com's own browser check
        time.sleep(0.3)
    return None


def next_list(page, number: int, sort: str, previous: str = "", seconds=15):
    """Wait for the given page of the unfiltered list, once its reviews are new and have stopped changing.

    Only identifying details are compared: other text, such as "helpful" counts, changes in place.

    Returns the page's state, or raises CollectionError describing what was on screen instead.
    """
    state = {}

    def ready(new):
        nonlocal state
        steady = new["text"] and new["text"] == state.get("text")
        state = new
        return (steady and new["text"] != previous and new["page"] == number
                and new["sort"] == sort and not new["filtered"]
                and new["slice"] == {"skip": (number - 1) * PAGE_SIZE, "sort": sort})
    if wait_for(page, LIST_STATE, ready, seconds):
        return state
    seen = {k: state.get(k) for k in ("page", "sort", "filtered", "slice")}
    raise CollectionError(f"Page {number} of the reviews didn't load (saw {seen}, "
                          f"text {'unchanged' if state.get('text') == previous else 'changed'})")


def sort_newest(page, tries=4) -> dict:
    # The sort box appears a moment after the reviews; sorting before then is ignored.
    unsorted = next_list(page, 1, "MOST_RELEVANT", seconds=40)
    for attempt in range(1, tries + 1):
        page.evaluate(SORT_NEWEST)
        try:
            return next_list(page, 1, "NEWEST_FIRST", unsorted["text"])
        except CollectionError:
            if attempt == tries:
                raise
        # Booking.com sometimes wrongly answers "No reviews match your filters".
        page.evaluate(SHOW_ALL)
        time.sleep(3)


def turn_page(page, number: int, previous: str, tries=3) -> dict:
    for attempt in range(1, tries + 1):
        # Click again only if the last click was ignored, so no page is skipped.
        if page.evaluate(LIST_STATE)["page"] == number - 1:
            page.evaluate(NEXT_PAGE)
        try:
            return next_list(page, number, "NEWEST_FIRST", previous)
        except CollectionError:
            if attempt == tries:
                raise


def review_pages(page, slug: str):
    """Yield the official figures, then the HTML of each page of reviews, newest first."""
    page.add_init_script(LET_REVIEWS_FINISH)
    page.goto(f"https://www.booking.com/hotel/au/{slug}.html", wait_until="domcontentloaded", timeout=45000)
    if not wait_for(page, "() => !!document.querySelector('[data-testid=\"fr-read-all-reviews\"]')", seconds=30):
        raise CollectionError("The hotel page didn't load, or no longer has a reviews button")
    yield parse_official(page.content())
    page.evaluate(OPEN_REVIEWS)
    current = sort_newest(page)
    number = 1
    while True:
        yield page.evaluate(CARDS_HTML)
        time.sleep(PAGE_PAUSE)
        if not page.evaluate(HAS_NEXT):
            return
        number += 1
        current = turn_page(page, number, current["text"])


# ---------- collection ----------

def collect(db, prop: str, cutoff: str, pages) -> dict:
    """Store reviews from an iterator of pages until the cutoff or already-collected reviews."""
    run_id = store.start_run(db, prop, "booking.com", cutoff)
    try:
        can_stop_early = store.has_full_history(db, prop, cutoff)
        official = next(pages)
        store.record_official(db, run_id, official)
        added = seen = rejected = 0
        last_date, last_batch = "9999-12-31", None
        for html in pages:
            batch, bad = parse_cards(html, prop)
            if len(bad) > len(batch):
                raise CollectionError(f"Most reviews on a page were unreadable ({bad[0] if bad else 'no cards'})")
            if not batch:
                raise CollectionError("A page contained no reviews")
            if batch == last_batch:
                raise CollectionError("The same page of reviews was shown twice")
            last_batch = batch
            dates = [r["review_date"] for r in batch]
            if dates != sorted(dates, reverse=True) or dates[0] > last_date:
                raise CollectionError("Reviews weren't in newest-first order")
            last_date = dates[-1]
            store.add_rejected(db, run_id, len(bad))
            rejected += len(bad)
            wanted = [r for r in batch if r["review_date"] >= cutoff]
            new, confirmed = store.save_page(db, run_id, wanted, "booking.com")
            added += new
            seen += len(batch) + len(bad)
            if last_date < cutoff or (can_stop_early and confirmed == len(batch)):
                break
        else:  # ran out of pages: we should have seen roughly every review
            if official.get("count") and seen < official["count"] * 0.8:
                raise CollectionError(f"Only {seen} of {official['count']} reviews were available")
        if not seen:
            raise CollectionError("No reviews were found")
        store.finish_run(db, run_id, "ok")
        return {"added": added, "seen": seen, "rejected": rejected}
    except BaseException as e:
        store.finish_run(db, run_id, "failed", str(e)[:500] or type(e).__name__)
        raise


def collect_property(prop: str, cutoff: str, attempts: int = 3, db_path=store.DB_PATH) -> dict:
    """Collect one property, retrying temporary failures with a growing pause."""
    for attempt in range(1, attempts + 1):
        db = store.connect(db_path)
        try:
            with open_page() as page:
                return collect(db, prop, cutoff, review_pages(page, prop))
        except (CollectionError, BrowserError, OSError) as e:
            reason = str(e).splitlines()[0]
            if attempt == attempts:
                raise CollectionError(reason) from e
            logging.warning("%s: attempt %d failed, retrying - %s", store.PROPERTIES[prop], attempt, reason)
            time.sleep(10 * attempt)
        finally:
            db.close()
