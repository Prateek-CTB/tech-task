"""Groups review comments into operational topics: Gemini's answer where there is one, otherwise keywords.

Booking.com asks guests separately what they liked and disliked, so the box a word appears in
tells us whether it is praise or a complaint: "clean" under "disliked" is about poor cleanliness.
Keywords are English only; without Gemini, comments in other languages are left without a topic.
"""
import json
import re

from . import gemini

# Each entry matches from the start of a word, so "nois" covers noise, noisy and noises.
# Entries ending in "$" match the whole word only.
KEYWORDS = {
    "Cleanliness": """clean dirt filth stain mould mold dust$ dusty hygien smell stink stank odour odor cockroach
        roach bedbug bed[ ]bug bugs$ insect rubbish trash hair$ hairs$ disgust gross$ unsanitary sewage sewerage
        grubby vacuum messy""",
    "Check-in": """check[- ]?in$ checking[ ]in$ checked[ ]in$ reception$ self[- ]check virtual door[ ]cod access[ ]cod
        code$ codes$ coding$ key$ keys$ keycard luggage late[ ]arrival front[ ]desk lobby""",
    "Staff": """staff receptionist manager management rude$ friendly unfriendly helpful unhelpful host$ hosts$
        employee personnel customer[ ]service service$ housekeep""",
    "Noise": """nois loud quiet sound snor thin[ ]wall hear$ party$ parties$ music traffic
        slam (?:can.?t|cannot|couldn.?t|no|hard[ ]to)[ ]sleep""",
    "Facilities": """bathroom toilet shower kitchen lift$ lifts$ elevator stairs$ upstairs$ wi-?fi internet laundry washing[ ]machine
        parking fridge kettle microwave towel air[- ]?con ac$ a/c heater heating fan$ fans$ tv$ facilit amenit
        breakfast sink$ sinks$ hot[ ]water socket outlet power[ ]point""",
    "Location": """locat position$ central close[ ]to near$ nearby walking[ ]distance walk[ ]to station$ transport
        neighbourhood neighborhood stadium distance""",
    "Room condition": """small$ tiny cramped spacious comfortable comfy uncomfortable mattress pillow sheet blanket
        doona linen bed$ beds$ bunk window ventilat run[- ]?down old$ worn$ broken damaged maintenance renovat
        paint carpet furniture lighting damp$ photo""",
    "Value for money": """price pricing pricey cheap expensive overpriced value$ money$ worth$ cost$ costs$ afford
        refund deposit charged paid$ pay$ fee$ fees$""",
    "Safety and security": """safe$ safety unsafe secur stole$ stolen steal theft thief thieves robbed danger scary
        threat harass aggressive abusive violen drug junkie police""",
}

# What exactly is wrong, for topics too broad to act on. The last four need someone's attention quickly.
# The dashboard lists the same names (FACILITY_PROBLEMS and URGENT_PROBLEMS in dashboard/lib/report.ts).
PROBLEMS = {
    "Bathrooms": r"""bathroom ensuite toilet shower(?![ ](?:gel|curtain)) hot[ ]water sink$ sinks$ drain""",
    "Air conditioning and heating": r"""air[- ]?con ac$ a/c heater heating fan$ fans$ ventilat stuffy boiling freezing
        hot\b(?![ ]water)""",
    "Kitchen and meals": r"""kitchen fridge kettle microwave toaster utensil cups$ mugs$ dishes cooking meal dinner
        breakfast""",
    "Wi-Fi": r"""wi-?fi internet""",
    "Lifts and stairs": r"""lift$ lifts$ elevator escalator stairs$ upstairs$""",
    "Towels and toiletries": r"""towel toiletries soap shampoo shower[ ]gel body[ ]?wash toilet[ ]paper""",
    "Lockers and power points": r"""locker socket outlet power[ ]point charger""",
    "Pests": r"""cockroach roach bed[- ]?bug bugs$ insect mice$ mouse$ rat$ rats$ pest$ pests$ infest""",
    "Locks and privacy": r"""without[ ]knocking walked[ ]in[ ]on privacy (?:broken|faulty|no)[ ](?:\w+[ ])?locks?$
        locks?[ ](?:was[ ]|were[ ]|is[ ])?broken (?:not|n.?t)[ ]lock$""",
    "Theft": r"""stole$ stolen steal theft thief thieves robbed went[ ]missing""",
    "Personal safety": r"""unsafe danger threat harass aggressive violent$ violence$ assault drug junkie police break[ ]in$ broke[ ]in$
        (?:not|n.?t|never)[ ](?:feel[ ]|felt[ ]|very[ ]|a[ ])*safe$""",
}

# Where to look in a review that Gemini says has one of these problems, when none of the words above are in it.
# They are too vague to find a problem with, and are only used to choose which part of the review to quote.
HINTS = {
    "Pests": """bug insect flies$ fly$ gnat ant$ ants$ spider mosquito rat mouse""",
    "Locks and privacy": """lock (?:entrance|front|back)[ ]door separated privacy private enter$ entered""",
    "Theft": """disappear missing took$ taken belongings help[ ]themselves""",
    "Personal safety": """uncomfortable abuse abusive safety scar(?:ed|y) intimidat angry break$ violent weapon hazard fire$""",
}

SCHEMA = """
CREATE TABLE IF NOT EXISTS review_topics (
    fingerprint TEXT NOT NULL REFERENCES reviews(fingerprint),
    topic TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('praise', 'complaint')),
    PRIMARY KEY (fingerprint, topic, kind)
);
CREATE TABLE IF NOT EXISTS review_problems (
    fingerprint TEXT NOT NULL REFERENCES reviews(fingerprint),
    problem TEXT NOT NULL,
    excerpt TEXT NOT NULL,  -- the part of the comment that mentions it, or empty if unknown
    PRIMARY KEY (fingerprint, problem)
);
"""


def _pattern(words: str) -> re.Pattern:
    # Phrases are written with "[ ]" so that they survive splitting on spaces.
    parts = re.findall(r"(?:\[[^\]]*\]|\([^)]*\)|\S)+", words)
    return re.compile(r"\b(?:" + "|".join(p[:-1] + r"\b" if p.endswith("$") else p for p in parts) + ")", re.I)


PATTERNS = {topic: _pattern(words) for topic, words in KEYWORDS.items()}
PROBLEM_PATTERNS = {problem: _pattern(words) for problem, words in PROBLEMS.items()}
HINT_PATTERNS = {problem: _pattern(words) for problem, words in HINTS.items()}


def find_topics(text: str) -> list[str]:
    return [topic for topic, pattern in PATTERNS.items() if pattern.search(text or "")]


def find_problems(text: str) -> list[str]:
    return [problem for problem, pattern in PROBLEM_PATTERNS.items() if pattern.search(text or "")]


def excerpt(text: str, problem: str) -> str:
    """The words around the first mention, because the worst part of a long complaint is often near its end."""
    match = PROBLEM_PATTERNS[problem].search(text) or (problem in HINTS and HINT_PATTERNS[problem].search(text))
    if not match:
        return ""
    start, end = max(0, match.start() - 90), min(len(text), match.end() + 90)
    part = text[start:end]
    if start:
        part = "…" + part.partition(" ")[2]
    if end < len(text):
        part = part.rpartition(" ")[0] + "…"
    return part


def classify_all(db) -> int:
    """Ask Gemini about new comments, then rebuild every topic so keyword changes reach old reviews too."""
    db.executescript(SCHEMA)
    gemini.classify_new(db, list(KEYWORDS), list(PROBLEMS))
    rows, problems = [], []
    for r in db.execute("SELECT r.fingerprint, r.liked, r.disliked, praise, complaints, problems, "
                        "t.disliked english FROM reviews r LEFT JOIN ai_topics USING (fingerprint) "
                        "LEFT JOIN translations t USING (fingerprint)").fetchall():
        for kind, box, answer in (("praise", "liked", "praise"), ("complaint", "disliked", "complaints")):
            found = find_topics(r[box]) if r[answer] is None else json.loads(r[answer])
            rows += [(r["fingerprint"], topic, kind) for topic in found]
        text = r["english"] or r["disliked"]
        found = json.loads(r["problems"]) if r["problems"] else find_problems(text)
        problems += [(r["fingerprint"], problem, excerpt(text, problem)) for problem in found]
    with db:
        db.execute("DELETE FROM review_topics")
        db.executemany("INSERT INTO review_topics VALUES (?,?,?)", rows)
        db.execute("DELETE FROM review_problems")
        db.executemany("INSERT INTO review_problems VALUES (?,?,?)", problems)
    return len(rows)


def export_answers(db, path) -> int:
    return gemini.export_answers(db, path, list(KEYWORDS), list(PROBLEMS))


def import_answers(db, path) -> int:
    return gemini.import_answers(db, path, list(KEYWORDS), list(PROBLEMS))
