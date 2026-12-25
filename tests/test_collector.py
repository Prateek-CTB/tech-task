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
def no_real_key(monkeypatch, tmp_path):
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setattr(gemini, "KEYS_FILE", tmp_path / "gemini_keys.json")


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


def test_an_export_says_when_booking_com_was_last_checked(db, tmp_path):
    booking.collect(db, PROP, CUTOFF, site(card(9), count=1))
    with pytest.raises(booking.CollectionError):  # a failed check doesn't count
        booking.collect(db, PROP, CUTOFF, site(booking.CollectionError("blocked")))
    checked = db.execute("SELECT finished_at FROM runs WHERE status='ok'").fetchone()[0]
    store.export_file(db, tmp_path / "out.csv")
    other = store.connect(":memory:")
    store.import_file(other, tmp_path / "out.csv")
    run = last_run(other)
    assert (run["source"], run["finished_at"], run["official_score"], run["official_count"]) == ("import", checked, 6.2, 1)
    assert not store.has_full_history(other, PROP, CUTOFF)  # a file never stops the collector from reading everything
    other.close()


@pytest.mark.parametrize("content", ["", "[]", '{"olympic-paddington": 1}', '{"olympic-paddington": {"checked": "soon", "score": "x"}}'])
def test_a_damaged_checks_file_is_ignored(db, tmp_path, content):
    booking.collect(db, PROP, CUTOFF, site(card(9), count=1))
    store.export_file(db, tmp_path / "out.csv")
    (tmp_path / "out.checks.json").write_text(content, encoding="utf-8")
    other = store.connect(":memory:")
    assert store.import_file(other, tmp_path / "out.csv")["added"] == 1
    assert last_run(other)["official_score"] is None and last_run(other)["status"] == "ok"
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


@pytest.mark.parametrize("text, expected", [
    ("Shower mouldy", ["Bathrooms"]),
    ("Absolutely boiling, the aircon was broken", ["Air conditioning and heating"]),
    ("The room was so hot", ["Air conditioning and heating"]),
    ("No hot water in the hotel", ["Bathrooms"]),  # not about the heat
    ("A kettle but no cups", ["Kitchen and meals"]),
    ("There was no lift", ["Lifts and stairs"]),
    ("Shower gel was almost empty", ["Towels and toiletries"]),
    ("Needed a bigger locker", ["Lockers and power points"]),
    ("Cockroaches in the fridge", ["Kitchen and meals", "Pests"]),
    ("Someone stole my charger", ["Lockers and power points", "Theft"]),
    ("I did not feel safe", ["Personal safety"]),
    ("Safe and quiet area", []),
    ("Cleaners walked in without knocking", ["Locks and privacy"]),
    ("Shared bathroom had broken key lock", ["Bathrooms", "Locks and privacy"]),
    ("The door code was clocking errors", []),  # not "lock"
])
def test_specific_problems(text, expected):
    assert topics.find_problems(text) == expected


def test_problems_come_only_from_complaints(db):
    booking.collect(db, PROP, CUTOFF, site(card(9, liked="Great shower", disliked="Cockroaches")))
    assert found_problems(db) == ["Pests"]
    assert found_problems(db) == ["Pests"]


def test_a_problem_is_saved_with_the_words_that_mention_it(db):
    long = "The room was dirty. " * 20 + "A guest was assaulted in the hallway. " + "Never again. " * 20
    booking.collect(db, PROP, CUTOFF, site(card(9, disliked=long)))
    assert found_problems(db) == ["Personal safety"]
    excerpt = db.execute("SELECT excerpt FROM review_problems").fetchone()[0]
    assert "guest was assaulted in the hallway" in excerpt and len(excerpt) < 220
    assert excerpt.startswith("…") and excerpt.endswith("…")


def test_a_translated_review_is_quoted_in_english(db, monkeypatch):
    booking.collect(db, PROP, CUTOFF, site(card(9, liked="", disliked="Camera sporca. Sono stato derubato.")))
    found = [{**labelled()[0], "problems": ["Theft"]}]
    fake_gemini(monkeypatch, found, [{"id": 0, "title": "Good", "liked": "", "disliked": "Dirty room. I was robbed."}])
    topics.classify_all(db)
    assert db.execute("SELECT excerpt FROM review_problems").fetchone()[0] == "Dirty room. I was robbed."


def test_a_problem_only_gemini_recognised_is_still_quoted(db, monkeypatch):
    text = "The room was small. " * 20 + "A man kept asking questions and I felt uncomfortable. " + "No towels. " * 20
    booking.collect(db, PROP, CUTOFF, site(card(9, disliked=text)))
    assert "Personal safety" not in found_problems(db)  # too vague for keywords alone
    fake_gemini(monkeypatch, [{**labelled("en")[0], "problems": ["Personal safety"]}])
    assert found_problems(db) == ["Personal safety"]
    assert "felt uncomfortable" in db.execute("SELECT excerpt FROM review_problems").fetchone()[0]


def test_topics_follow_the_liked_and_disliked_boxes(db):
    booking.collect(db, PROP, CUTOFF, site(card(9, liked="Clean", disliked="Noisy")))
    for _ in range(2):  # running it again must not duplicate anything
        topics.classify_all(db)
    found = {(r["topic"], r["kind"]) for r in db.execute("SELECT * FROM review_topics")}
    assert found == {("Cleanliness", "praise"), ("Noise", "complaint")}
    assert db.execute("SELECT COUNT(*) FROM review_topics").fetchone()[0] == 2


class Sent(list):
    """The text of each request, and the key it was sent with."""
    def __init__(self):
        super().__init__()
        self.keys = []


def fake_gemini(monkeypatch, *replies):
    """Answers each request with the next reply (a list, or an HTTP error code) and records what was sent."""
    sent, queue = Sent(), list(replies)

    def urlopen(request, timeout):
        sent.keys.append(request.get_header("X-goog-api-key"))
        sent.append(json.loads(request.data)["contents"][0]["parts"][0]["text"])
        reply = queue.pop(0)
        if isinstance(reply, int):
            raise urllib.error.HTTPError(request.full_url, reply, "", {}, io.BytesIO(b"{}"))
        if reply == "daily limit":
            raise urllib.error.HTTPError(request.full_url, 429, "", {}, io.BytesIO(b'{"quotaId": "RequestsPerDay"}'))
        if reply == "bad key":
            raise urllib.error.HTTPError(request.full_url, 400, "", {}, io.BytesIO(b'{"reason": "API_KEY_INVALID"}'))
        return io.BytesIO(json.dumps({"candidates": [{"content": {"parts": [{"text": json.dumps(reply)}]}}]}).encode())

    monkeypatch.setenv("GEMINI_API_KEY", "test")
    monkeypatch.setattr(gemini.urllib.request, "urlopen", urlopen)
    monkeypatch.setattr(gemini.time, "sleep", lambda _s: None)
    return sent


def found_topics(db):
    topics.classify_all(db)
    return {(r["topic"], r["kind"]) for r in db.execute("SELECT * FROM review_topics")}


def found_problems(db):
    topics.classify_all(db)
    return [r["problem"] for r in db.execute("SELECT problem FROM review_problems ORDER BY problem")]


def test_gemini_problems_replace_keywords_only_when_it_answered(db, monkeypatch):
    booking.collect(db, PROP, CUTOFF, site(card(9, liked="", disliked="Scarafaggi, shower")))
    fake_gemini(monkeypatch, [{"id": 0, "praise": [], "complaints": ["Cleanliness"], "language": "en"}])
    assert found_problems(db) == ["Bathrooms"]  # an answer without problems, as before they were added
    monkeypatch.setattr(gemini, "PROMPT", gemini.PROMPT + "Changed")
    fake_gemini(monkeypatch, [{"id": 0, "praise": [], "complaints": [], "problems": ["Pests", "Aliens"], "language": "en"}])
    assert found_problems(db) == ["Pests"]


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


@pytest.mark.parametrize("problem", ["daily limit", "bad key", 403])
def test_the_next_key_takes_over(db, monkeypatch, problem):
    booking.collect(db, PROP, CUTOFF, site(card(9, liked="", disliked="Sporca")))
    gemini.KEYS_FILE.write_text('["second", "test", 5]')  # added in the dashboard; repeats and rubbish are ignored
    sent = fake_gemini(monkeypatch, problem, labelled(), [{"id": 0, "title": "Good", "liked": "", "disliked": "Dirty"}])
    assert translations(db) == [("Good", "", "Dirty")]
    assert sent.keys == ["test", "second", "second"]  # the first key isn't tried again


def test_a_key_added_in_the_dashboard_is_enough(db, monkeypatch):
    booking.collect(db, PROP, CUTOFF, site(card(9, liked="", disliked="Sporca")))
    sent = fake_gemini(monkeypatch, labelled("en"))
    monkeypatch.setenv("GEMINI_API_KEY", "")
    gemini.KEYS_FILE.write_text('["only"]')
    assert found_topics(db) == {("Cleanliness", "complaint")} and sent.keys == ["only"]


@pytest.mark.parametrize("content", ["", "not json", "{}"])
def test_an_unreadable_key_file_is_ignored(db, content):
    gemini.KEYS_FILE.write_text(content)
    assert gemini.api_keys() == []


def test_what_is_left_for_gemini_is_recorded(db, monkeypatch):
    booking.collect(db, PROP, CUTOFF, site(card(9, liked="", disliked="Sporca")))
    state = lambda: tuple(db.execute("SELECT to_group, to_translate, problem FROM ai_status").fetchone())
    fake_gemini(monkeypatch, "daily limit")
    topics.classify_all(db)
    assert state() == (1, 0, "daily request limit reached")
    fake_gemini(monkeypatch, labelled(), 400)
    topics.classify_all(db)
    assert state() == (0, 1, "HTTP 400")
    fake_gemini(monkeypatch, [{"id": 0, "title": "Good", "liked": "", "disliked": "Dirty"}])
    topics.classify_all(db)
    assert state() == (0, 0, "")


def test_changing_the_topics_asks_gemini_again_and_keeps_old_answers_until_then(db, monkeypatch):
    booking.collect(db, PROP, CUTOFF, site(card(9, liked="", disliked="Sporca, derubato")))
    fake_gemini(monkeypatch, [{"id": 0, "praise": [], "complaints": ["Cleanliness"]}])
    found_topics(db)
    monkeypatch.setattr(gemini, "PROMPT", gemini.PROMPT + "New topic")
    fake_gemini(monkeypatch, 400)
    assert found_topics(db) == {("Cleanliness", "complaint")}
    fake_gemini(monkeypatch, [{"id": 0, "praise": [], "complaints": ["Cleanliness", "Safety and security"]}])
    assert found_topics(db) == {("Cleanliness", "complaint"), ("Safety and security", "complaint")}


def test_dashboard_lists_the_same_topics_and_problems():
    source = (store.ROOT / "dashboard/lib/report.ts").read_text(encoding="utf-8")
    def listed(name):
        return json.loads("[" + source.split(f"export const {name} = [")[1].split("]")[0].strip().rstrip(",") + "]")
    assert listed("TOPICS") == list(topics.KEYWORDS)
    assert listed("FACILITY_PROBLEMS") + listed("URGENT_PROBLEMS") == list(topics.PROBLEMS)


def test_gemini_is_told_about_every_topic_and_problem():
    assert all(f"\n- {name}: " in gemini.PROMPT for name in [*topics.KEYWORDS, *topics.PROBLEMS])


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


def exported(db, monkeypatch, tmp_path):
    """A translated review, exported together with Gemini's answers."""
    booking.collect(db, PROP, CUTOFF, site(card(9, liked="", disliked="Derubato")))
    fake_gemini(monkeypatch, [{**labelled(complaints=["Safety and security"])[0], "problems": ["Theft"]}],
                [{"id": 0, "title": "Good", "liked": "", "disliked": "Robbed"}])
    topics.classify_all(db)
    store.export_file(db, tmp_path / "out.csv")
    assert topics.export_answers(db, tmp_path / "out.csv") == 1
    return tmp_path / "out.csv"


def load(path):
    """Import a file into an empty database, as the import command does."""
    other = store.connect(":memory:")
    store.import_file(other, path)
    topics.import_answers(other, path)
    topics.classify_all(other)
    return other


def test_exported_answers_are_loaded_without_asking_gemini_again(db, monkeypatch, tmp_path):
    path = exported(db, monkeypatch, tmp_path)
    sent = fake_gemini(monkeypatch)
    other = load(path)
    assert sent == []
    assert translations(other) == [("Good", "", "Robbed")]
    assert found_topics(other) == {("Safety and security", "complaint")} and found_problems(other) == ["Theft"]
    assert tuple(other.execute("SELECT to_group, to_translate, problem FROM ai_status").fetchone()) == (0, 0, "")
    other.close()


@pytest.mark.parametrize("content", [None, "", "[]", "{}", '{"version": "x", "model": "m", "answers": [1, {}, {"fingerprint": 5}]}'])
def test_a_missing_or_damaged_answers_file_is_ignored(db, monkeypatch, tmp_path, content):
    path = exported(db, monkeypatch, tmp_path)
    answers = path.with_suffix(".gemini.json")
    answers.unlink()
    if content is not None:
        answers.write_text(content, encoding="utf-8")
    monkeypatch.setenv("GEMINI_API_KEY", "")
    other = load(path)
    assert total(other) == 1 and translations(other) == []
    other.close()


def test_answers_from_a_file_are_checked_and_never_replace_newer_ones(db, monkeypatch, tmp_path):
    path = exported(db, monkeypatch, tmp_path)
    answers = path.with_suffix(".gemini.json")
    data = json.loads(answers.read_text(encoding="utf-8"))
    data["answers"][0].update(complaints=["Made up", "Noise"], problems=["Made up"], title="x" * 500)
    data["answers"].append({**data["answers"][0], "fingerprint": "not a review"})
    answers.write_text(json.dumps(data), encoding="utf-8")
    monkeypatch.setenv("GEMINI_API_KEY", "")
    other = load(path)
    assert found_topics(other) == {("Noise", "complaint")} and found_problems(other) == [] and translations(other) == []
    other.close()
    topics.import_answers(db, path)
    assert found_problems(db) == ["Theft"]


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
