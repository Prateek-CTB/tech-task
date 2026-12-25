# Booking.com Review Insights Dashboard

Collects public Booking.com guest reviews for four Azzurro Hotels properties and shows operations staff how each one is rating, what is changing, and what guests complain about.

| Property | Booking.com page |
|---|---|
| Olympic Hotel Paddington | [olympic-paddington](https://www.booking.com/hotel/au/olympic-paddington.html) |
| Potts Point | [venus-potts-point-sydney](https://www.booking.com/hotel/au/venus-potts-point-sydney.html) |
| Central Sydney | [venus-surry-hills](https://www.booking.com/hotel/au/venus-surry-hills.html) |
| Darling Harbour | [chateau-de-venus](https://www.booking.com/hotel/au/chateau-de-venus.html) |

## What the dashboard shows

- The property with the lowest rating over the last 4 weeks, and its most common complaint
- This week's average against last week's, overall and per property, always with the number of reviews
- Weekly trends for the average rating and for positive and negative reviews
- What guests complain about and praise, by topic; each topic opens the reviews behind it
- A side-by-side comparison of the four properties
- A review feed with date, property, score and topic filters
- A warning when a property's data is out of date or its last update failed

## Quick start

You need Python 3.12+ and Node.js 22.13+. It was built and tested on Windows 11 with Python 3.13 and Node.js 22.15.

### 1. Install

Windows (PowerShell):

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

Linux or macOS:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

### 2. Add a Gemini key (optional)

Copy `.env.example` to `.env` and fill in `GEMINI_API_KEY`. Gemini then groups comments into topics, including those that aren't in English. Without a key everything still works, using keywords. `.env` is ignored by git.

### 3. Get some reviews

Either load the sample data (487 real reviews, 28 June to 23 December 2026), which needs no scraping:

```bash
python -m collector import data/sample_reviews.csv
```

or collect live from Booking.com:

```bash
python -m collector setup      # once: downloads the background browser (about 73 MB)
python -m collector collect    # first run reads the last 26 weeks, about 4 minutes
```

With only the sample data loaded, the dashboard correctly warns that no live update has completed yet. "This week" is always the current calendar week, so choose a longer date range if the sample is older than that.

### 4. Open the dashboard

```bash
cd dashboard
npm ci
npm run build
npm start
```

Then open http://localhost:3000.

## Collector commands

Run these from the project folder with the Python environment active.

| Command | What it does |
|---|---|
| `python -m collector collect` | Fetch new reviews for all four properties |
| `python -m collector collect --weeks 52` | Go further back |
| `python -m collector collect --property chateau-de-venus` | Only one property |
| `python -m collector status` | Review counts, date ranges and the result of the last run |
| `python -m collector import file.csv` | Load reviews from CSV or JSON, using the columns in the sample file |
| `python -m collector export file.csv` | Write all reviews to CSV |
| `python -m collector classify` | Group comments into topics again, for example after adding a Gemini key |

`collect` exits with an error code if any property fails, so a scheduler can detect it. Activity is logged to `data/collector.log`.

### Keeping it up to date

Updates run in the background with no browser window, but nothing is scheduled by default. On the machine that hosts it, run `collect` from Task Scheduler or cron. For example, every 6 hours on Linux:

```cron
0 */6 * * * cd /path/to/tech-task && .venv/bin/python -m collector collect
```

## How it works

```mermaid
flowchart LR
    A[Booking.com<br>property pages] --> B[Collector<br>Python + Obscura]
    F[CSV or JSON file] --> C
    B --> C[Checks and<br>duplicate removal]
    C --> D[(SQLite<br>data/reviews.db)]
    D --> E[Topic grouping<br>Gemini or keywords]
    E --> D
    D --> G[Dashboard<br>Next.js]
```

| Path | Contents |
|---|---|
| `collector/booking.py` | Browser control, page parsing and the collection run |
| `collector/store.py` | Validation, duplicate detection, database, import and export |
| `collector/topics.py` | Topic keywords, and the choice between Gemini and keywords |
| `collector/gemini.py` | Gemini requests, saved answers and error handling |
| `dashboard/lib/report.ts` | Every calculation shown on the dashboard |
| `dashboard/lib/db.ts` | Read-only database access |
| `dashboard/app`, `dashboard/components` | Page, charts and filters |
| `tests`, `dashboard/lib/report.test.ts` | Automated tests |

SQLite was chosen because one machine runs everything and there is no database server to look after. The collector is the only part that writes; the dashboard opens the file read-only.

## How reviews are collected

Booking.com offers no API access here and answers plain web requests with a browser check. The collector opens each property page in [Obscura](https://github.com/h4ckf0r0day/obscura), a windowless browser, opens the guest reviews panel, sorts by newest first and pages through it.

**Why not simply read the hotel page?** It embeds ten reviews per property, but all 40 of them scored 8 to 10 while the hotels average 6.2 to 6.5. Using them would have made every property look excellent, so the collector reads the full list.

**Reliability**

- *Right page, every time.* Before a page is saved, its page number, sort order, filters and position in the full list are checked. Repeated or out-of-order pages fail the run.
- *Slow responses.* Booking.com's page abandons its own review request after about two seconds and then wrongly shows "No reviews match your filters". The collector lets that request finish.
- *Retries.* Each property gets three attempts with growing pauses. One property failing does not stop the others.
- *No lost data.* Each page is saved as it is read. After a failed run, the next one reads past the reviews it left behind, so no gap remains.
- *Page changes.* If reviews can't be found or read, the run is marked as failed with a reason and the dashboard shows a warning.

**Duplicates and updates.** Booking.com shows no review ID, so a review is identified by a fingerprint of its contents. Once a property has a complete run, later runs stop at the first page made up entirely of known reviews.

**Data quality.** Reviews with an unreadable date, a date in the future or a score outside 1 to 10 are rejected and counted. As a completeness check, all 155 Olympic Hotel Paddington reviews were collected; their average of 6.25 matches the 6.2 Booking.com publishes.

**Responsible use.** Only public reviews are read, without logging in, one page at a time with a pause between pages and at most two properties at once. Guest names are not stored. Obscura's standard build is used rather than its "stealth" build, though it does identify itself as a regular Chrome browser. Booking.com's terms restrict automated collection, so for long-term use the better source is the property's own Booking.com partner account; its reviews can be loaded with `import`.

## How insights are calculated

- **Weeks** run Monday to Sunday, using the review date. "Today" is taken in Sydney time.
- **Negative** means a score below 7. Everything else is positive.
- **Small samples.** Changes are only coloured as good or bad when both weeks have at least 10 reviews. The 4-week average is shown alongside.
- **Topics.** Booking.com asks separately what guests liked and disliked, so the box a comment is in decides whether it is praise or a complaint. A review can have several topics.
- **Complaint percentages** are out of negative reviews with a written complaint. Nearly half of the sample reviews (232 of 487) are a score with no comment, and counting those would understate every problem.

### Topic grouping: Gemini, with keywords as the fallback

With a key set, new comments are sent to Gemini Helium (`gemini-helium`) in batches of 25. It can only answer with the eight topics. Answers are checked and saved, so each review is sent once and the results don't change between runs. If Gemini is unavailable or over its limit, those comments use keywords until the next run tries again.

| Checked by hand on 50 random complaints | Grouped correctly |
|---|---|
| Gemini | about 48 |
| Keywords | about 32 |

This was one person's judgement, made while seeing both answers, so treat it as a guide rather than a precise score. Keywords mostly lose out on other languages and on words with more than one meaning.

Only the liked and disliked text is sent to Google, never hotel, guest or stay details. On Gemini's free tier, Google may use what is sent to improve its products; the paid tier doesn't. Set `GEMINI_MODEL` in `.env` to use a different model.

## Known limitations

- **Topics can be wrong.** Gemini misreads the odd comment. Without Gemini, comments that aren't in English usually get no topic. The dashboard shows how many didn't fit one, and every topic links to its reviews.
- **Eight topics only.** Some serious complaints, such as theft or feeling unsafe, have no topic of their own.
- **Weekly numbers are small**, often fewer than 10 per property, so weekly changes are noisy.
- **A significant Booking.com redesign will stop collection** until the parser is updated. The dashboard keeps working and warns that data is out of date.
- **Edited or deleted reviews.** An edited review would be stored as a new one, and reviews removed from Booking.com stay in the database.
- **Identical reviews.** Two reviews that match in every detail are both kept if they appear on the same page, but count as one if they fall on different pages.
- **Hosting.** Booking.com may treat a cloud server more strictly than a home or office connection, so test collection there early. Linux has not been tested yet.
- **No login.** Anyone who can reach the dashboard's address can open it, so keep it on a private network or put a password in front.

## Tests

```bash
python -m pytest          # collector: parsing, duplicates, updates, failures, topics, Gemini
cd dashboard && npm test  # weeks, comparisons, topic shares, filters
```

The tests need no network access or Gemini key.
