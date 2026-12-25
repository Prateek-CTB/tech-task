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

SCHEMA = """
CREATE TABLE IF NOT EXISTS review_topics (
    fingerprint TEXT NOT NULL REFERENCES reviews(fingerprint),
    topic TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('praise', 'complaint')),
    PRIMARY KEY (fingerprint, topic, kind)
);
"""


def _pattern(words: str) -> re.Pattern:
    # Phrases are written with "[ ]" so that they survive splitting on spaces.
    parts = re.findall(r"(?:\[[^\]]*\]|\([^)]*\)|\S)+", words)
    return re.compile(r"\b(?:" + "|".join(p[:-1] + r"\b" if p.endswith("$") else p for p in parts) + ")", re.I)


PATTERNS = {topic: _pattern(words) for topic, words in KEYWORDS.items()}


def find_topics(text: str) -> list[str]:
    return [topic for topic, pattern in PATTERNS.items() if pattern.search(text or "")]


def classify_all(db) -> int:
    """Ask Gemini about new comments, then rebuild every topic so keyword changes reach old reviews too."""
    db.executescript(SCHEMA)
    gemini.classify_new(db, list(KEYWORDS))
    rows = []
    for r in db.execute("SELECT r.fingerprint, liked, disliked, praise, complaints FROM reviews r "
                        "LEFT JOIN ai_topics USING (fingerprint)").fetchall():
        for kind, box, answer in (("praise", "liked", "praise"), ("complaint", "disliked", "complaints")):
            found = find_topics(r[box]) if r[answer] is None else json.loads(r[answer])
            rows += [(r["fingerprint"], topic, kind) for topic in found]
    with db:
        db.execute("DELETE FROM review_topics")
        db.executemany("INSERT INTO review_topics VALUES (?,?,?)", rows)
    return len(rows)
