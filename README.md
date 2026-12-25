# Booking.com Review Insights Dashboard

[![Tests](https://github.com/Prateek-CTB/tech-task/actions/workflows/tests.yml/badge.svg)](https://github.com/Prateek-CTB/tech-task/actions/workflows/tests.yml)

**[Open the live dashboard](https://hotel-review-insights.onrender.com)** (it may take up to a minute to wake up)

Collects public Booking.com guest reviews for four Azzurro Hotels properties and shows operations staff how each one is rating, what is changing, and what guests complain about.

| Property | Booking.com page |
|---|---|
| Olympic Hotel Paddington | [olympic-paddington](https://www.booking.com/hotel/au/olympic-paddington.html) |
| Potts Point | [venus-potts-point-sydney](https://www.booking.com/hotel/au/venus-potts-point-sydney.html) |
| Central Sydney | [venus-surry-hills](https://www.booking.com/hotel/au/venus-surry-hills.html) |
| Darling Harbour | [chateau-de-venus](https://www.booking.com/hotel/au/chateau-de-venus.html) |

## What the dashboard shows

![Overview screen](docs/overview.png)

| Screen | What it answers |
|---|---|
| **Overview** | How is this week going against last week, which reviews need checking now, what should be fixed first, and how do the four properties compare? Includes weekly trends for the average rating and for positive and negative reviews. |
| **Properties** | How do the four rate side by side, and what is each one praised and criticised for? |
| **Topics** | What do guests complain about and praise, is it changing, and which property does it come from? Splits facilities into specific problems, such as bathrooms, air conditioning and lifts. |
| **Reviews** | What did guests actually write? Search, sort, and filter by date, property, score and topic. |
| **Weekly report** | What should this week's meeting cover? A summary of any week, for all properties or one, to print or save as a PDF. |
| **Data status** | Is anything missing or out of date? Also explains how each number is worked out, and is where Gemini keys are added. |

**Needs checking** lists reviews that mention pests, theft, personal safety, or locks and privacy, whatever the score, because one of these matters even when the average looks fine.

Dates can be set to this week, last week, 4 weeks, 12 weeks, 6 months or a custom range. Every topic and complaint figure opens the reviews behind it, and the chosen property and dates carry over between screens. Averages are always shown with the number of reviews. If a property's data is out of date or its last update failed, a warning appears. It works on phones and in light or dark mode.

![Topics screen](docs/topics.png)

![Weekly report](docs/report.png)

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

Copy `.env.example` to `.env` and fill in `GEMINI_API_KEY`. Gemini then groups comments into topics and translates reviews that aren't in English. Without a key the dashboard still works: topics come from keywords, and reviews stay in their original language. `.env` is ignored by git.

You can also add backup keys on the **Data status** screen. When a key reaches its daily limit or stops working, the collector moves on to the next one. Google's free limit is per project, so a second key from the same project adds nothing. Keys are checked with Google, saved on the server in `data/gemini_keys.json` (also ignored by git), and only their last four characters are ever shown.

### 3. Get some reviews

Either load the sample data (487 real reviews, 28 June to 23 December 2026), which needs no scraping. It comes with Gemini's topics and translations, so no key is needed either:

```bash
python -m collector import data/sample_reviews.csv
```

or collect live from Booking.com:

```bash
python -m collector setup      # once: downloads the background browser (about 73 MB)
python -m collector collect    # first run reads the last 26 weeks, about 4 minutes
```

With only the sample data loaded, the dashboard soon warns, correctly, that newer reviews may be missing. "This week" is always the current calendar week, so choose a longer date range if the sample is older than that.

### 4. Open the dashboard

```bash
cd dashboard
npm ci
npm run build
npm start
```

Then open http://localhost:3000.

`npm start` only accepts connections from the same computer. To share the dashboard on a private network, use `npm start -- -H 0.0.0.0`. Gemini keys can then only be changed with a password, which you set as `SETTINGS_PASSWORD` in `.env`. Set it as well if you put the dashboard behind a proxy.

### Put it online (optional)

`render.yaml` and `Dockerfile` put the dashboard on [Render](https://render.com) for free, where anyone with the link can open it:

1. In Render, choose **New > Blueprint** and connect this repository.
2. Once it is running, share the link shown at the top of the service's page.

The website shows the reviews in `data/sample_reviews.csv` and when they were last synced with Booking.com. It doesn't collect new ones itself, because the free plan doesn't keep saved files. To update it, run `collect` on your computer, then `python -m collector export data/sample_reviews.csv`, and push the changed files. Gemini keys can't be changed on it. It sleeps after 15 minutes without visitors, and then takes up to a minute to open.

## Collector commands

Run these from the project folder with the Python environment active.

| Command | What it does |
|---|---|
| `python -m collector collect` | Fetch new reviews for all four properties |
| `python -m collector collect --weeks 52` | Go further back |
| `python -m collector collect --property chateau-de-venus` | Only one property |
| `python -m collector status` | Review counts, date ranges and the result of the last run |
| `python -m collector import file.csv` | Load reviews from CSV or JSON, using the columns in the sample file |
| `python -m collector export file.csv` | Write all reviews to CSV. Gemini's answers, and when each property was last checked, go into `file.gemini.json` and `file.checks.json` next to it, and `import` loads all three |
| `python -m collector classify` | Group and translate reviews without collecting, for example after adding a Gemini key |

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
    D --> E[Topics and translations<br>Gemini, or keywords for topics]
    E --> D
    D --> G[Dashboard<br>Next.js]
```

| Path | Contents |
|---|---|
| `collector/booking.py` | Browser control, page parsing and the collection run |
| `collector/store.py` | Validation, duplicate detection, database, import and export |
| `collector/topics.py` | Topic and problem keywords, and the choice between Gemini and keywords |
| `collector/gemini.py` | Gemini topics, problems and translations, saved answers, keys and error handling |
| `dashboard/lib/report.ts` | Every calculation shown on the dashboard |
| `dashboard/lib/db.ts` | Read-only database access |
| `dashboard/lib/keys.ts` | Gemini keys added on the dashboard, and who may change them |
| `Dockerfile`, `render.yaml` | The website on Render |
| `dashboard/app` | The six screens and the styles |
| `dashboard/components` | Navigation, charts, filters and the review card |
| `tests`, `dashboard/lib/report.test.ts` | Automated tests |
| `.github/workflows/tests.yml` | Runs the tests, and the steps in this README, on Ubuntu for every push |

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
- **Small samples.** Changes are only coloured as good or bad when both periods have at least 10 reviews. The 4-week average is shown alongside. With fewer than 5 comments, shares are written as "1 of 2" rather than as a percentage.
- **Topics.** Booking.com asks separately what guests liked and disliked, so the box a comment is in decides whether it is praise or a complaint. A review can have several topics.
- **Complaint percentages** are out of negative reviews with a written complaint. Nearly half of the sample reviews (232 of 487) are a score with no comment, and counting those would understate every problem.

### Topic grouping: Gemini, with keywords as the fallback

With a key set, new comments are sent to Gemini Helium (`gemini-helium`) in batches of 25. It can only answer with the nine topics: cleanliness, check-in, staff, noise, facilities, location, room condition, value for money, and safety and security. Answers are checked and saved, so results don't change between runs. If the topics or instructions in the code change, every comment is sent once more and keeps its old answer until the new one arrives. If Gemini is unavailable, comments without an answer use keywords until the next run tries again.

| Checked by hand on 50 random complaints | Grouped correctly |
|---|---|
| Gemini | about 48 |
| Keywords | about 32 |

This was one person's judgement, made while seeing both answers and before the safety topic was added, so treat it as a guide rather than a precise score. Keywords mostly lose out on other languages and on words with more than one meaning.

### Specific problems

Each comment about what a guest disliked is also checked for 11 specific problems: seven to do with facilities, and the four behind the "Needs checking" list. Gemini finds them, or keywords if it hasn't read the comment. The list quotes the part of the review that mentions the problem, in English, not just its opening words.

### Translations

Reviews that Gemini identifies as another language are translated in a separate request, in batches of 10. The dashboard shows the English version, marked as translated, with the guest's own words one click away. A translation that is missing, or far longer than the original, is rejected and tried again on the next run.

### Limits and privacy

Google's free tier allowed this project 20 requests a day per model. Everyday updates fit within that; grouping and translating the whole sample took 16. When the limit is reached, the collector stops asking until the next run.

Only the liked and disliked text is sent to Google, plus the title of reviews being translated. Hotel, guest and stay details are never sent. On Gemini's free tier, Google may use what is sent to improve its products; the paid tier doesn't. Set `GEMINI_MODEL` in `.env` to use a different model.

## Known limitations

- **Topics can be wrong.** Gemini misreads the odd comment, and the keyword version of the safety topic is rough. Without Gemini, comments that aren't in English usually get no topic. The dashboard shows how many didn't fit one, and every topic links to its reviews.
- **Translations can be wrong.** All 45 in the sample were compared with the originals and none changed what the guest meant, but this was one reading, not a professional check.
- **"Needs checking" can miss or misread a review.** Gemini flagged 27 of the sample reviews. When they were read through by hand, 3 were doubtful, such as a guest who found others "over-friendly". Treat it as a prompt to read the review.
- **Weekly numbers are small**, often fewer than 10 per property, so weekly changes are noisy.
- **A significant Booking.com redesign will stop collection** until the parser is updated. The dashboard keeps working and warns that data is out of date.
- **Edited or deleted reviews.** An edited review would be stored as a new one, and reviews removed from Booking.com stay in the database.
- **Identical reviews.** Two reviews that match in every detail are both kept if they appear on the same page, but count as one if they fall on different pages.
- **Hosting.** Booking.com may treat a cloud server more strictly than a home or office connection, so test collection there early. The automated tests run on Ubuntu, but live collection has only been done from Windows.
- **No login.** Anyone who can reach the dashboard's address can read it. Keep it on a private network if the reviews shouldn't be public.

## Tests

```bash
python -m pytest          # collector: parsing, duplicates, updates, failures, topics, problems, Gemini, keys, translations
cd dashboard && npm test  # weeks, comparisons, issues, topic shares, weekly report, search and filters
```

The tests need no network access or Gemini key. GitHub Actions runs them on Ubuntu for every push. It also installs the background browser, builds the dashboard from the sample data and opens every screen, then does the same for the website. It does not collect from Booking.com.

## Credits

The layout takes inspiration from [next-shadcn-dashboard-starter](https://github.com/kiranism/next-shadcn-dashboard-starter); no code was copied. Icons are from [Lucide](https://lucide.dev) and the typeface is [Geist](https://vercel.com/font).
