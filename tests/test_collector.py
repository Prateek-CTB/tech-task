"""Tests for parsing, de-duplication, updates, validation and failure handling.

Cards copy Booking.com's real markup, with made-up guests and text. No network needed.
"""
import io
import json
import urllib.error

import pytest

from collector import booking, gemini, store, topics

PROP = "olympic-paddington"
CUTOFF = "2026-01-01"


def card(day, score="7.0", liked="Close to stadium", disliked="Noisy", name="Test Guest"):
    return f"""<div data-testid="review-card"><div data-testid="review-avatar"><div><div><h4>{name}</h4></div>
      <div><img alt=""><span> Australia</span></div></div></div>
      <span data-testid="review-room-name">Double Room</span>
      <span data-testid="review-num-nights">2 nights&nbsp;·&nbsp;</span>
      <span data-testid="review-stay-date">March 2026</span>
      <span data-testid="review-traveler-type">Couple</span>
      <span data-testid="review-date">Reviewed: March {day}, 2026</span><h4 data-testid="review-title">Good</h4>
      <div data-testid="review-score"><div>Scored {score} </div><div>{score}</div></div>
      <div data-testid="review-positive-text"><span>{liked}</span></div>
      <div data-testid="review-negative-text"><span>{disliked}</span></div></div>"""


def site(*pages, count=None):
    """Imitates booking.review_pages. A page may be an exception to raise."""
    yield {"score": 6.2, "count": count, "categories": {}}
    for page in pages:
        if isinstance(page, Exception):
            raise page
        yield page


@pytest.fixture(autouse=True)
def no_real_key(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "")  # tests never use the key in .env


@pytest.fixture
def db():
    connection = store.connect(":memory:")
    yield connection
    connection.close()


def total(db):
    return db.execute("SELECT COUNT(*) FROM reviews").fetchone()[0]


def last_run(db):
    return db.execute("SELECT * FROM runs ORDER BY id DESC").fetchone()


def test_parses_every_field_and_leaves_out_the_guest_name():
    [review], bad = booking.parse_cards(card(5), PROP)
    assert not bad
    assert review == {
        "property": PROP, "review_date": "2026-03-05", "score": 7.0, "title": "Good",
        "liked": "Close to stadium", "disliked": "Noisy", "room_type": "Double Room", "nights": 2,
        "stay_month": "March 2026", "traveller_type": "Couple", "country": "Australia"}


def test_parses_a_ten_and_official_figures():
    assert booking.parse_cards(card(5, "10"), PROP)[0][0]["score"] == 10
    html = ('<script type="application/ld+json">{"aggregateRating":{"ratingValue":6.2,"reviewCount":155}}</script>'
            '"__typename":"RatingScore","name":"hotel_clean","translation":"Cleanliness","value":6.693')
    assert booking.parse_official(html) == {"score": 6.2, "count": 155, "categories": {"Cleanliness": 6.69}}


@pytest.mark.parametrize("change", [
    {"score": "0"}, {"score": "11"}, {"score": None}, {"review_date": ""},
    {"review_date": "soon"}, {"review_date": "2999-01-01"}, {"property": "elsewhere"}])
def test_rejects_untrustworthy_reviews(change):
    with pytest.raises(ValueError):
        store.clean({"property": PROP, "review_date": "2026-03-05", "score": "7", **change})


def test_second_run_adds_no_duplicates_and_stops_early(db):
    pages = [card(9) + card(8), card(7) + card(6)]
    assert booking.collect(db, PROP, CUTOFF, site(*pages))["added"] == 4
    again = booking.collect(db, PROP, CUTOFF, site(*pages, RuntimeError("read too far")))
    assert again["added"] == 0 and total(db) == 4


def test_picks_up_newly_published_reviews(db):
    booking.collect(db, PROP, CUTOFF, site(card(8) + card(7)))
    assert booking.collect(db, PROP, CUTOFF, site(card(9) + card(8), card(7)))["added"] == 1


def test_identical_reviews_on_one_page_are_both_kept(db):
    page = card(9, liked="", disliked="") * 2
    booking.collect(db, PROP, CUTOFF, site(page))
    booking.collect(db, PROP, CUTOFF, site(page))
    assert total(db) == 2


def test_failure_keeps_data_and_the_next_run_fills_the_gap(db):
    booking.collect(db, PROP, CUTOFF, site(card(5)))
    with pytest.raises(booking.CollectionError):
        booking.collect(db, PROP, CUTOFF, site(card(9), booking.CollectionError("dropped")))
    assert last_run(db)["status"] == "failed" and last_run(db)["error"] == "dropped"
    assert total(db) == 2
    # Day 9 is already stored, but days 8-6 behind it were missed.
    booking.collect(db, PROP, CUTOFF, site(card(9), card(8), card(7), card(6), card(5)))
    assert total(db) == 5


def test_going_further_back_does_not_stop_early(db):
    booking.collect(db, PROP, "2026-03-05", site(card(9), card(5), card(2)))
    assert total(db) == 2
    booking.collect(db, PROP, "2026-03-01", site(card(9), card(5), card(2)))
    assert total(db) == 3


@pytest.mark.parametrize("pages, count", [
    ([], None),                                       # nothing at all
    (["<p>changed layout</p>"], None),                # no cards
    ([card(9, "n/a") * 2 + card(8)], None),           # mostly unreadable
    ([card(5) + card(9)], None),                      # sorting not applied
    ([card(9), card(9)], None),                       # stale page repeated
    ([card(9)], 100),                                 # far fewer than advertised
])
def test_suspicious_pages_are_recorded_as_failures(db, pages, count):
    with pytest.raises(booking.CollectionError):
        booking.collect(db, PROP, CUTOFF, site(*pages, count=count))
    assert last_run(db)["status"] == "failed"


def test_temporary_failure_is_retried(monkeypatch, tmp_path):
    calls = []

    class Page:
        def __enter__(self):
            calls.append(1)
            if len(calls) == 1:
                raise booking.CollectionError("temporary")

        def __exit__(self, *_):
            return False

    monkeypatch.setattr(booking, "open_page", Page)
    monkeypatch.setattr(booking, "review_pages", lambda _page, _slug: site(card(9)))
    monkeypatch.setattr(booking.time, "sleep", lambda _s: None)
    assert booking.collect_property(PROP, CUTOFF, db_path=tmp_path / "t.db")["added"] == 1
    assert len(calls) == 2


def test_export_then_import_round_trip(db, tmp_path):
    booking.collect(db, PROP, CUTOFF, site(card(9, liked='Great, "really"') + card(8)))
    store.export_file(db, tmp_path / "out.csv")
    assert store.import_file(db, tmp_path / "out.csv")["added"] == 0  # already there
    other = store.connect(":memory:")
    assert store.import_file(other, tmp_path / "out.csv") == {"rows": 2, "added": 2, "errors": []}
    other.close()


def test_import_accepts_display_names_and_reports_bad_rows(db, tmp_path):
    rows = [{"property": "Potts Point", "review_date": "2026-03-05", "score": 4},
            {"property": "Potts Point", "review_date": "2026-03-05", "score": 40}]
    (tmp_path / "in.json").write_text(json.dumps(rows), encoding="utf-8")
    result = store.import_file(db, tmp_path / "in.json")
    assert result["added"] == 1 and result["errors"] == ["row 2: score out of range 40.0"]


@pytest.mark.parametrize("text, expected", [
    ("Room was not clean", ["Cleanliness"]),
    ("Thin walls and snoring", ["Noise"]),
    ("Had to enter door codes at check-in", ["Check-in"]),
    ("The staff were rude", ["Staff"]),
    ("Overpriced for what it is", ["Value for money"]),
    ("Close to the station", ["Location"]),
    ("No lift, shared toilets", ["Facilities"]),
    ("Broken bed", ["Room condition"]),
    ("Lots of stairs", ["Facilities"]),
    ("Doors slamming all night", ["Noise"]),
    ("My wallet was stolen", ["Safety and security"]),
    ("Did not feel safe", ["Safety and security"]),
    ("Drug users in the hallway", ["Safety and security"]),
    ("Nothing really", []),
    ("I was told to pack faster in the hallway", []),  # not "old", "ac" or "hall"
])
def test_topics(text, expected):
    assert topics.find_topics(text) == expected


def test_topics_follow_the_liked_and_disliked_boxes(db):
    booking.collect(db, PROP, CUTOFF, site(card(9, liked="Clean", disliked="Noisy")))
    for _ in range(2):  # running it again must not duplicate anything
        topics.classify_all(db)
    found = {(r["topic"], r["kind"]) for r in db.execute("SELECT * FROM review_topics")}
    assert found == {("Cleanliness", "praise"), ("Noise", "complaint")}
    assert db.execute("SELECT COUNT(*) FROM review_topics").fetchone()[0] == 2


def fake_gemini(monkeypatch, *replies):
    """Answers each request with the next reply (a list, or an HTTP error code) and records what was sent."""
    sent, queue = [], list(replies)

    def urlopen(request, timeout):
        sent.append(json.loads(request.data)["contents"][0]["parts"][0]["text"])
        reply = queue.pop(0)
        if isinstance(reply, int):
            raise urllib.error.HTTPError(request.full_url, reply, "", {}, io.BytesIO(b"{}"))
        if reply == "daily limit":
            raise urllib.error.HTTPError(request.full_url, 429, "", {}, io.BytesIO(b'{"quotaId": "RequestsPerDay"}'))
        return io.BytesIO(json.dumps({"candidates": [{"content": {"parts": [{"text": json.dumps(reply)}]}}]}).encode())

    monkeypatch.setenv("GEMINI_API_KEY", "test")
    monkeypatch.setattr(gemini.urllib.request, "urlopen", urlopen)
    monkeypatch.setattr(gemini.time, "sleep", lambda _s: None)
    return sent


def found_topics(db):
    topics.classify_all(db)
    return {(r["topic"], r["kind"]) for r in db.execute("SELECT * FROM review_topics")}


def test_gemini_answers_replace_keywords_and_are_asked_for_once(db, monkeypatch):
    booking.collect(db, PROP, CUTOFF, site(card(9, liked="", disliked="Sporca", name="Secret Name")))
    # Praise is dropped because the guest left "liked" empty; the unknown topic and id are ignored.
    sent = fake_gemini(monkeypatch, [{"id": 0, "praise": ["Staff"], "complaints": ["Cleanliness", "Aliens"]},
                                     {"id": 7, "praise": [], "complaints": ["Noise"]}])
    assert found_topics(db) == {("Cleanliness", "complaint")}
    assert found_topics(db) == {("Cleanliness", "complaint")}  # no second request
    assert len(sent) == 1 and "Sporca" in sent[0] and "Secret" not in sent[0]


def test_gemini_temporary_error_is_retried(db, monkeypatch):
    booking.collect(db, PROP, CUTOFF, site(card(9, liked="", disliked="Sporca")))
    fake_gemini(monkeypatch, 503, [{"id": 0, "praise": [], "complaints": ["Cleanliness"]}])
    assert found_topics(db) == {("Cleanliness", "complaint")}


@pytest.mark.parametrize("replies", [(400,), (429, 429, 429), ("not a list",) * 3, ([],)])
def test_keywords_take_over_when_gemini_fails(db, monkeypatch, replies):
    booking.collect(db, PROP, CUTOFF, site(card(9, liked="", disliked="Noisy")))
    fake_gemini(monkeypatch, *replies)
    assert found_topics(db) == {("Noise", "complaint")}


def test_nothing_more_is_sent_once_the_daily_limit_is_reached(db, monkeypatch):
    booking.collect(db, PROP, CUTOFF, site(card(9, disliked="Noisy"), card(8, disliked="Dirty")))
    monkeypatch.setattr(gemini, "BATCH", 1)
    monkeypatch.setattr(gemini, "WORKERS", 1)
    sent = fake_gemini(monkeypatch, "daily limit")
    assert ("Noise", "complaint") in found_topics(db)
    assert len(sent) == 1


def test_changing_the_topics_asks_gemini_again_and_keeps_old_answers_until_then(db, monkeypatch):
    booking.collect(db, PROP, CUTOFF, site(card(9, liked="", disliked="Sporca, derubato")))
    fake_gemini(monkeypatch, [{"id": 0, "praise": [], "complaints": ["Cleanliness"]}])
    found_topics(db)
    monkeypatch.setattr(gemini, "PROMPT", gemini.PROMPT + "New topic")
    fake_gemini(monkeypatch, 400)
    assert found_topics(db) == {("Cleanliness", "complaint")}
    fake_gemini(monkeypatch, [{"id": 0, "praise": [], "complaints": ["Cleanliness", "Safety and security"]}])
    assert found_topics(db) == {("Cleanliness", "complaint"), ("Safety and security", "complaint")}


def test_dashboard_lists_the_same_topics():
    source = (store.ROOT / "dashboard/lib/report.ts").read_text(encoding="utf-8")
    listed = source.split("export const TOPICS = [")[1].split("]")[0]
    assert json.loads(f"[{listed.strip().rstrip(',')}]") == list(topics.KEYWORDS)


def translations(db):
    topics.classify_all(db)
    return [tuple(r) for r in db.execute("SELECT title, liked, disliked FROM translations")]


def labelled(language="it", complaints=("Cleanliness",)):
    return [{"id": 0, "praise": [], "complaints": list(complaints), "language": language}]


def test_foreign_reviews_are_translated_once(db, monkeypatch):
    booking.collect(db, PROP, CUTOFF, site(card(9, liked="", disliked="Sporca")))
    # The guest left "liked" empty, so a translation for it is made up and must be dropped.
    sent = fake_gemini(monkeypatch, labelled(), [{"id": 0, "title": "Good", "liked": "Great", "disliked": " Dirty "}])
    assert translations(db) == [("Good", "", "Dirty")]
    assert translations(db) == [("Good", "", "Dirty")]
    assert len(sent) == 2
    monkeypatch.setattr(gemini, "PROMPT", gemini.PROMPT + "New topic")
    fake_gemini(monkeypatch, labelled())  # new topics don't need a new translation
    assert translations(db) == [("Good", "", "Dirty")]


@pytest.mark.parametrize("language", ["en", "", "not a language!", None])
def test_english_reviews_are_not_sent_for_translation(db, monkeypatch, language):
    booking.collect(db, PROP, CUTOFF, site(card(9, liked="", disliked="Dirty")))
    sent = fake_gemini(monkeypatch, labelled(language))
    assert translations(db) == [] and len(sent) == 1


@pytest.mark.parametrize("bad", [
    {"title": "Good", "liked": "", "disliked": ""},  # incomplete
    {"title": "Good", "disliked": 5},
    {"title": "Good", "liked": "", "disliked": "Dirty - wait, let me keep it natural: Dirty. (Literal: Dirty) -> Dirty"},
])
def test_unusable_translations_are_dropped_and_tried_again_next_time(db, monkeypatch, bad):
    booking.collect(db, PROP, CUTOFF, site(card(9, liked="", disliked="Sporca")))
    fake_gemini(monkeypatch, labelled(), [{"id": 0, **bad}])
    assert translations(db) == []
    assert db.execute("SELECT topic FROM review_topics").fetchone()[0] == "Cleanliness"
    fake_gemini(monkeypatch, [{"id": 0, "title": "Good", "liked": "", "disliked": "Dirty"}])
    assert translations(db) == [("Good", "", "Dirty")]


def test_database_from_before_translations_is_upgraded(db, monkeypatch):
    booking.collect(db, PROP, CUTOFF, site(card(9, liked="", disliked="Sporca")))
    db.execute("CREATE TABLE ai_topics (fingerprint TEXT PRIMARY KEY, model TEXT NOT NULL, "
               "praise TEXT NOT NULL, complaints TEXT NOT NULL)")
    db.execute("INSERT INTO ai_topics SELECT fingerprint, 'old', '[]', '[\"Noise\"]' FROM reviews")
    db.commit()
    fake_gemini(monkeypatch, 400)
    assert found_topics(db) == {("Noise", "complaint")}
    fake_gemini(monkeypatch, labelled("en"))
    assert found_topics(db) == {("Cleanliness", "complaint")}
