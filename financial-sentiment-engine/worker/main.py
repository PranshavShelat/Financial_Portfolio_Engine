import math
import re
import threading
import time
import yfinance as yf
import psycopg2
import os
import json
import logging
import ollama
from datetime import datetime, timezone

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')

DATABASE_URL = os.getenv("DATABASE_URL")
OLLAMA_HOST = os.getenv("OLLAMA_HOST", "http://host.docker.internal:11434")

# Raise Yahoo errors instead of returning empty data, so a network failure is not mistaken for an unknown ticker.
try:
    yf.config.debug.hide_exceptions = False
except AttributeError:
    pass

OLLAMA_TIMEOUT = 60  # seconds for one grading request
CYCLE_SECONDS = 300  # a cycle starts every 5 minutes, measured from the previous start

# Initialize Ollama client
client = ollama.Client(host=OLLAMA_HOST, timeout=OLLAMA_TIMEOUT)

DEFAULT_ASSETS = ["^NSEI", "NQ=F", "BANKBEES.NS", "GLD"]
NO_NEWS_TEXT = "No recent news found for this asset."

# What a ticker may look like after normalising (letters, digits and . ^ = -, as in BRK.B, ^NSEI, NQ=F, BTC-USD).
# Anything else (empty, SQL, paths, very long strings) is ignored instead of being sent to Yahoo and the model.
VALID_TICKER = re.compile(r"[A-Z0-9.^=\-]{1,20}")
YAHOO_TIMEOUT = 20  # seconds per Yahoo request
YAHOO_CALL_TIMEOUT = 90  # seconds for a whole Yahoo lookup, which may make several requests
TICKER_CHECK_TTL = 3600  # seconds a "does Yahoo know this ticker" answer is reused

# Columns added after the first release. Run at startup so an existing database is upgraded in place.
MIGRATION = """
CREATE TABLE IF NOT EXISTS sentiment_logs (
    id SERIAL PRIMARY KEY,
    asset_symbol VARCHAR(50) NOT NULL,
    sentiment_score INTEGER NOT NULL,
    sentiment_label VARCHAR(20) NOT NULL,
    news_source TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE sentiment_logs ADD COLUMN IF NOT EXISTS news_provider TEXT;
ALTER TABLE sentiment_logs ADD COLUMN IF NOT EXISTS news_url TEXT;
ALTER TABLE sentiment_logs ADD COLUMN IF NOT EXISTS news_published_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE sentiment_logs ADD COLUMN IF NOT EXISTS graded_ok BOOLEAN;
ALTER TABLE sentiment_logs ADD COLUMN IF NOT EXISTS no_news BOOLEAN DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_sentiment_logs_asset_created ON sentiment_logs (asset_symbol, created_at DESC);
"""

def migrate():
    try:
        conn = psycopg2.connect(DATABASE_URL)
        cur = conn.cursor()
        cur.execute(MIGRATION)
        conn.commit()
        cur.close()
        conn.close()
        logging.info("sentiment_logs schema is up to date.")
    except Exception as e:
        logging.error(f"Schema migration failed: {e}")

# Tables whose tickers get graded: everything on a watchlist or held in a portfolio.
TICKER_TABLES = ("watchlists", "portfolio_items")

def normalise_ticker(raw):
    """Ticker as stored by the API: trimmed and upper-case."""
    return str(raw).strip().upper() if raw is not None else ""

def fetch_user_tickers(cur):
    """Tickers from the watchlist and portfolio tables that exist (a fresh database may have neither yet)."""
    cur.execute("SELECT " + ", ".join(f"to_regclass('{t}') IS NOT NULL" for t in TICKER_TABLES) + ";")
    present = [t for t, ok in zip(TICKER_TABLES, cur.fetchone()) if ok]
    if not present:
        return []
    cur.execute(" UNION ".join(f"SELECT ticker FROM {t}" for t in present) + ";")
    return [row[0] for row in cur.fetchall()]

def is_valid_ticker(ticker):
    return VALID_TICKER.fullmatch(ticker) is not None

def get_dynamic_assets():
    """The default assets plus every valid watchlist and portfolio ticker, normalised and de-duplicated;
    defaults only if the lookup fails."""
    assets = list(DEFAULT_ASSETS)
    try:
        conn = psycopg2.connect(DATABASE_URL)
        try:
            cur = conn.cursor()
            raw = fetch_user_tickers(cur)
            cur.close()
        finally:
            conn.close()
    except Exception as e:
        logging.error(f"Error fetching dynamic assets: {e}")
        return assets
    invalid = []
    for ticker in sorted({normalise_ticker(t) for t in raw}):
        if not is_valid_ticker(ticker):
            invalid.append(ticker)
        elif ticker not in assets:
            assets.append(ticker)
    if invalid:
        shown = ", ".join(repr(t[:24] + ("..." if len(t) > 24 else "")) for t in invalid[:5])
        logging.warning(f"Ignoring {len(invalid)} invalid ticker(s): {shown}")
    return assets

def run_with_timeout(fn, seconds):
    """Return fn() or raise TimeoutError if it takes longer than `seconds`. yfinance has no overall timeout, so the
    call runs in a daemon thread; a call that hangs is abandoned rather than holding up the cycle."""
    outcome = {}
    def target():
        try:
            outcome["value"] = fn()
        except BaseException as e:
            outcome["error"] = e
    thread = threading.Thread(target=target, daemon=True)
    thread.start()
    thread.join(seconds)
    if thread.is_alive():
        raise TimeoutError(f"no answer within {seconds}s")
    if "error" in outcome:
        raise outcome["error"]
    return outcome.get("value")

# Yahoo's errors for a symbol it has no data for (as opposed to a network or rate-limit failure).
YAHOO_MISSING_ERRORS = tuple(
    getattr(yf.exceptions, name) for name in ("YFPricesMissingError", "YFTickerMissingError", "YFTzMissingError")
    if hasattr(yf.exceptions, name))

def is_not_found(error):
    """True for an HTTP 404 from Yahoo (raised as an HTTPError carrying the response)."""
    return getattr(getattr(error, "response", None), "status_code", None) == 404

_ticker_checks = {}  # ticker -> (known_to_yahoo, monotonic time of the check)

def yahoo_knows(ticker, now=None):
    """True if Yahoo has price history for the ticker, False if it does not, None if Yahoo could not be asked.
    Answers are cached for TICKER_CHECK_TTL so an unknown ticker is not re-checked every cycle; failures are not cached."""
    now = time.monotonic() if now is None else now
    cached = _ticker_checks.get(ticker)
    if cached is not None and now - cached[1] < TICKER_CHECK_TTL:
        return cached[0]
    try:
        history = run_with_timeout(
            lambda: yf.Ticker(ticker).history(period="1mo", timeout=YAHOO_TIMEOUT), YAHOO_CALL_TIMEOUT)
        known = history is not None and not history.empty
    except YAHOO_MISSING_ERRORS:
        known = False
    except Exception as e:
        if not is_not_found(e):  # Yahoo answers 404 "Quote not found" for a symbol it doesn't have
            logging.warning(f"Could not check {ticker} with Yahoo: {e}")
            return None
        known = False
    _ticker_checks[ticker] = (known, now)
    return known

def parse_news_item(item):
    """Headline, publisher, link and publish time from a yfinance news item (new and old formats)."""
    content = item.get('content') or {}
    title = content.get('title') or item.get('title')
    provider = (content.get('provider') or {}).get('displayName') or item.get('publisher')
    url = ((content.get('clickThroughUrl') or {}).get('url')
           or (content.get('canonicalUrl') or {}).get('url')
           or item.get('link'))
    published = content.get('pubDate') or content.get('displayTime')
    if not published and item.get('providerPublishTime'):
        published = datetime.fromtimestamp(item['providerPublishTime'], tz=timezone.utc).isoformat()
    return {"title": title, "provider": provider, "url": url, "published_at": published}

FETCH_FAILED = object()

def scrape_news(ticker):
    """Latest headline for the ticker; None when Yahoo has no headline; FETCH_FAILED when the fetch failed."""
    logging.info(f"Scraping news for {ticker}...")
    try:
        items = run_with_timeout(lambda: yf.Ticker(ticker).news, YAHOO_CALL_TIMEOUT)
        for item in items or []:
            parsed = parse_news_item(item)
            if parsed["title"]:
                return parsed
    except Exception as e:
        logging.error(f"yfinance error for {ticker}: {e}")
        return FETCH_FAILED
    return None

def analyze_sentiment(asset, news_text):
    """Ask Llama 3 to grade the headline. Returns (grade, graded_ok); graded_ok is False when the model
    was unreachable or gave no usable answer, and the grade is then a neutral/50 placeholder."""
    logging.info(f"Analyzing sentiment for {asset} using Llama 3...")
    
    prompt = f"""
    You are a financial analyst. Analyze the following news headline for the asset: {asset}.
    Determine if the sentiment is bullish, bearish, or neutral. Also provide a confidence score from 1 to 100.
    
    News Headline: "{news_text}"
    
    You must respond ONLY with a valid JSON object in this exact format, with no extra text or markdown:
    {{"sentiment_label": "bullish", "sentiment_score": 85}}
    """
    
    try:
        response = client.chat(model='llama3', messages=[
            {
                'role': 'user',
                'content': prompt,
            }
        ])
        
        result_text = response['message']['content'].strip()
        # Clean up any potential markdown if Llama 3 disobeys
        if result_text.startswith("```json"):
            result_text = result_text[7:-3]
        if result_text.startswith("```"):
            result_text = result_text[3:-3]
            
        grade = json.loads(result_text)
        label = str(grade.get("sentiment_label", "")).strip().lower()
        score = int(grade.get("sentiment_score"))
        if label not in ("bullish", "bearish", "neutral"):
            raise ValueError(f"unexpected label {label!r}")
        return {"sentiment_label": label, "sentiment_score": max(1, min(100, score))}, True
    except Exception as e:
        logging.error(f"Llama 3 grading failed for {asset}: {e}")
        return {"sentiment_label": "neutral", "sentiment_score": 50}, False

# Rows older than this are deleted, except each asset's newest row and its newest successful grade,
# which are always kept.
RETENTION = "10 minutes"

PRUNE_SQL = """
    DELETE FROM sentiment_logs
    WHERE created_at < NOW() - %s::interval
      AND id NOT IN (
          SELECT DISTINCT ON (asset_symbol) id
          FROM sentiment_logs
          ORDER BY asset_symbol, created_at DESC, id DESC
      )
      AND id NOT IN (
          SELECT DISTINCT ON (asset_symbol) id
          FROM sentiment_logs
          WHERE graded_ok IS TRUE
          ORDER BY asset_symbol, created_at DESC, id DESC
      );
"""

def prune_old_logs(cur):
    """Delete old rows to prevent database bloat, keeping for every asset, however old, its newest row (so an asset
    whose news fetch keeps failing still shows its last result) and its newest row with graded_ok true (so the last
    real grade survives a model outage, when the newest rows are neutral/50 placeholders)."""
    cur.execute(PRUNE_SQL, (RETENTION,))
    return cur.rowcount

def save_to_db(asset, sentiment_data, news_source, news=None, graded_ok=None, no_news=False):
    """Save the result to PostgreSQL."""
    news = news or {}
    try:
        conn = psycopg2.connect(DATABASE_URL)
        cur = conn.cursor()
        
        cur.execute("""
            INSERT INTO sentiment_logs (asset_symbol, sentiment_score, sentiment_label, news_source,
                                        news_provider, news_url, news_published_at, graded_ok, no_news)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
        """, (
            asset, 
            sentiment_data.get('sentiment_score', 50), 
            sentiment_data.get('sentiment_label', 'neutral'), 
            news_source,
            news.get('provider'),
            news.get('url'),
            news.get('published_at'),
            graded_ok,
            no_news,
        ))
        
        prune_old_logs(cur)

        conn.commit()
        cur.close()
        conn.close()
        logging.info(f"Saved {asset} sentiment to database.")
    except Exception as e:
        logging.error(f"Database error: {e}")

def already_graded(asset, headline):
    """True if the asset's newest stored row is a successful grade of this same headline. Any lookup error
    returns False, so the headline is graded as usual."""
    try:
        conn = psycopg2.connect(DATABASE_URL)
        try:
            cur = conn.cursor()
            cur.execute("""
                SELECT news_source, graded_ok FROM sentiment_logs
                WHERE asset_symbol = %s ORDER BY created_at DESC, id DESC LIMIT 1;
            """, (asset,))
            row = cur.fetchone()
            cur.close()
        finally:
            conn.close()
    except Exception as e:
        logging.error(f"Could not read the last grade for {asset}: {e}")
        return False
    return row is not None and row[0] == headline and row[1] is True

def job():
    logging.info("Starting scheduled scraping job...")
    assets = get_dynamic_assets()
    for asset in assets:
        if yahoo_knows(asset) is False:
            logging.info(f"Skipping {asset}: Yahoo has no price history for it (checked again within the hour).")
            continue
        news = scrape_news(asset)
        if news is FETCH_FAILED:
            # Yahoo could not be reached: save nothing, so the asset keeps its last good row.
            logging.warning(f"Skipping {asset}: news fetch failed.")
        elif news is None:
            # Nothing to grade: record that there was no headline instead of grading placeholder text.
            save_to_db(asset, {"sentiment_label": "neutral", "sentiment_score": 50}, NO_NEWS_TEXT, no_news=True)
        elif already_graded(asset, news["title"]):
            # Same headline as the last successful grade: keep that grade instead of re-asking the model,
            # whose answers vary from run to run. Retention always keeps the newest row, so it stays.
            logging.info(f"Skipping {asset}: headline unchanged since its last grade.")
        else:
            sentiment, graded_ok = analyze_sentiment(asset, news["title"])
            save_to_db(asset, sentiment, news["title"], news=news, graded_ok=graded_ok)
        time.sleep(1) # Be polite between scrapes
    logging.info("Job complete. Waiting for next cycle.")

def next_cycle_start(cycle_start, now, interval=CYCLE_SECONDS):
    """When the next cycle starts: on a fixed cadence counted from this cycle's start, so cycles don't drift by the
    time each one takes. If this cycle overran, the start times already missed are skipped, not run late."""
    slots = max(1, math.ceil((now - cycle_start) / interval))
    return cycle_start + slots * interval

def run_forever(job_fn, interval=CYCLE_SECONDS, clock=time.monotonic, sleep=time.sleep, max_cycles=None):
    """Run job_fn now and then every `interval` seconds; one cycle at a time, never overlapping."""
    cycle_start = clock()
    cycles = 0
    while max_cycles is None or cycles < max_cycles:
        try:
            job_fn()
        except Exception:
            logging.exception("Cycle failed; trying again next cycle.")
        cycles += 1
        now = clock()
        next_start = next_cycle_start(cycle_start, now, interval)
        skipped = round((next_start - cycle_start) / interval) - 1
        if skipped:
            logging.warning(f"Cycle took {now - cycle_start:.0f}s, longer than {interval}s: skipping {skipped} cycle(s).")
        logging.info(f"Next cycle in {max(0, next_start - now):.0f}s.")
        sleep(max(0, next_start - clock()))
        cycle_start = next_start

if __name__ == "__main__":
    logging.info(f"Worker started. Connecting to Llama 3 at {OLLAMA_HOST}...")
    migrate()
    run_forever(job)
