from fastapi import FastAPI, HTTPException, Depends, Response, status
from fastapi.middleware.cors import CORSMiddleware
import os
import psycopg2
import redis
import yfinance as yf
import ollama
import json
import re
import math
import urllib.request
from datetime import datetime, timezone
from curl_cffi import requests
from typing import Annotated, Literal, Optional
from pydantic import BaseModel, Field
from fastapi import Path as PathParam, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from fastapi.security import OAuth2PasswordRequestForm

from . import models, database, auth
from .database import engine, get_db

# Create the database tables
models.Base.metadata.create_all(bind=engine)

app = FastAPI(title="Financial Sentiment Engine API")

# Browser origins allowed to call the API: CORS_ORIGINS, comma-separated (default: the local Next.js frontend)
CORS_ORIGINS = [o.strip().rstrip("/") for o in
                os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Bad input answers 400 with one readable sentence in `detail` (the frontend shows `detail` when it is a string).
FIELD_NAMES = {"shares": "Shares", "purchase_price": "Price", "purchase_date": "Date", "ticker": "Ticker",
               "username": "Username", "password": "Password", "url": "Link", "query": "Question",
               "item_id": "Item id"}

@app.exception_handler(RequestValidationError)
async def readable_validation_error(request: Request, exc: RequestValidationError):
    errors = exc.errors()
    first = errors[0] if errors else {}
    loc = [str(x) for x in first.get("loc", ()) if x not in ("body", "query", "path")]
    field = FIELD_NAMES.get(loc[-1], loc[-1].replace("_", " ").capitalize()) if loc else "Input"
    kind, ctx = first.get("type", ""), first.get("ctx") or {}
    if kind in ("greater_than", "greater_than_equal"):
        msg = f"{field} must be greater than 0." if ctx.get("gt") == 0 else f"{field} is too small."
    elif kind in ("less_than", "less_than_equal"):
        msg = f"{field} is too large."
    elif kind == "finite_number":
        msg = f"{field} must be a real number."
    elif kind == "missing":
        msg = f"{field} is required."
    elif kind in ("float_parsing", "float_type", "int_parsing", "int_type"):
        msg = f"{field} must be a number."
    elif kind in ("string_too_long",):
        msg = f"{field} is too long."
    else:
        msg = f"{field} is not valid."
    return JSONResponse(status_code=400, content={"detail": msg})

def finite_or_none(x):
    """The value as a float when it is a real number, else None (JSON can't carry NaN or infinity)."""
    try:
        f = float(x)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None

DATABASE_URL = os.getenv("DATABASE_URL")
REDIS_URL = os.getenv("REDIS_URL")
OLLAMA_HOST = os.getenv("OLLAMA_HOST", "http://host.docker.internal:11434")

try:
    llama_client = ollama.Client(host=OLLAMA_HOST)
except Exception as e:
    print(f"Could not init Ollama client: {e}")

# Columns added to sentiment_logs after the first release (the worker runs the same statements). Idempotent and
# additive, so an existing database is upgraded in place and keeps its rows.
SENTIMENT_MIGRATION = """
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
CREATE INDEX IF NOT EXISTS sentiment_logs_asset_created_idx ON sentiment_logs (asset_symbol, created_at DESC);
"""
NO_NEWS_TEXTS = ("No recent news found for this asset.",)  # what the worker stores when there is no headline

def migrate_sentiment_logs():
    try:
        conn = psycopg2.connect(DATABASE_URL)
        cur = conn.cursor()
        cur.execute(SENTIMENT_MIGRATION)
        conn.commit()
        cur.close()
        conn.close()
    except Exception as e:
        print(f"sentiment_logs migration failed: {e}")

def migrate_users():
    """Case-insensitive unique usernames. Existing case-duplicates (e.g. Bob and bob) are left alone: the index is
    skipped with a warning, and register still refuses new case-variants."""
    try:
        with engine.begin() as c:
            dupes = c.exec_driver_sql("SELECT lower(username) FROM users GROUP BY 1 HAVING count(*) > 1").fetchall()
            if dupes:
                print(f"WARNING: {len(dupes)} username(s) exist in more than one letter case; skipping the "
                      "case-insensitive unique index on users. Merge or rename them, then restart the API.")
            else:
                c.exec_driver_sql("CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_uq ON users (lower(username))")
    except Exception as e:
        print(f"users migration failed: {e}")

if DATABASE_URL:
    migrate_sentiment_logs()
    migrate_users()

def ollama_status() -> str:
    """'connected' if the Ollama server answers within 1.5 s, otherwise 'unreachable'."""
    try:
        with urllib.request.urlopen(f"{OLLAMA_HOST.rstrip('/')}/api/tags", timeout=1.5) as r:
            return "connected" if r.status == 200 else "unreachable"
    except Exception:
        return "unreachable"

def parse_news_item(item: dict) -> dict:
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
    return {"title": title, "provider": provider, "url": url or "", "published_at": published}

redis_client = None
if REDIS_URL:
    try:
        redis_client = redis.from_url(REDIS_URL)
        redis_client.ping()
    except Exception as e:
        print(f"Could not connect to Redis globally: {e}")

def get_cached_stock_data(ticker: str):
    """Fetch stock info, caching in Redis for 60 seconds if available."""
    cache_key = f"stock_data:{ticker}"
    
    if redis_client:
        try:
            cached = redis_client.get(cache_key)
            if cached:
                return json.loads(cached)
        except Exception as e:
            print(f"Redis get error: {e}")
            
    price = None
    prev_close = None
    currency = "USD"
    name = ticker
    
    try:
        stock = yf.Ticker(ticker)
        info = stock.info or {}
        currency = info.get("currency", "USD")
        name = info.get("shortName") or info.get("longName") or ticker
        price = info.get("currentPrice") or info.get("regularMarketPrice") or info.get("navPrice")
        prev_close = info.get("previousClose") or info.get("regularMarketPreviousClose")
        
        if not price or not prev_close:
            hist = stock.history(period="5d")
            if len(hist) >= 2:
                if not prev_close:
                    prev_close = float(hist['Close'].iloc[-2])
                if not price:
                    price = float(hist['Close'].iloc[-1])
            elif len(hist) == 1:
                if not price:
                    price = float(hist['Close'].iloc[0])
    except Exception as e:
        print(f"yfinance error for {ticker}: {e}")
        
    price, prev_close = finite_or_none(price), finite_or_none(prev_close)
    data = {
        "price": price,
        "prev_close": prev_close,
        "currency": currency,
        "name": name
    }
    
    if redis_client and price is not None:
        try:
            redis_client.setex(cache_key, 60, json.dumps(data))
        except Exception as e:
            print(f"Redis set error: {e}")
            
    return data

# Yahoo symbols: letters, digits and . ^ = - (BRK-B, RELIANCE.NS, ^NSEI, NQ=F, EURUSD=X), plus & (M&M.NS).
TICKER_RE = re.compile(r"^[A-Z0-9.^=&\-]{1,20}$")
WATCHLIST_MAX = 50

def normalize_ticker(raw) -> Optional[str]:
    """Upper-cased, trimmed symbol, or None when it isn't a plausible Yahoo symbol."""
    t = (raw or "").strip().upper() if isinstance(raw, str) else ""
    return t if TICKER_RE.match(t) else None

def require_ticker(raw) -> str:
    t = normalize_ticker(raw)
    if not t:
        raise HTTPException(status_code=400, detail="That isn't a valid ticker symbol. Use letters, numbers, dots or dashes, for example AAPL, BRK-B or RELIANCE.NS.")
    return t

def lookup_ticker(ticker: str) -> Optional[str]:
    """The security's name when Yahoo Finance has prices for the symbol, else None."""
    data = get_cached_stock_data(ticker)
    return (data.get("name") or ticker) if data.get("price") is not None else None

def require_known_ticker(raw) -> tuple:
    """(symbol, name) for a symbol Yahoo knows; 400 with a clear message otherwise."""
    t = require_ticker(raw)
    name = lookup_ticker(t)
    if not name:
        raise HTTPException(status_code=400, detail=f"Couldn't find {t} on Yahoo Finance. Check the symbol (Indian shares end in .NS or .BO).")
    return t, name

@app.get("/health")
def health_check():
    health_status = {"status": "ok", "db": "disconnected", "redis": "disconnected", "ollama": ollama_status()}
    
    try:
        if DATABASE_URL:
            conn = psycopg2.connect(DATABASE_URL)
            conn.close()
            health_status["db"] = "connected"
    except Exception as e:
        print(f"DB Error: {e}")
        
    try:
        if redis_client:
            redis_client.ping()
            health_status["redis"] = "connected"
    except Exception as e:
        print(f"Redis Error: {e}")
        
    return health_status

@app.get("/api/sentiments")
def get_latest_sentiments():
    try:
        conn = psycopg2.connect(DATABASE_URL)
        cur = conn.cursor()
        
        cur.execute("""
            SELECT DISTINCT ON (asset_symbol) 
                asset_symbol, sentiment_score, sentiment_label, news_source, created_at,
                news_provider, news_url, news_published_at, graded_ok, no_news
            FROM sentiment_logs
            ORDER BY asset_symbol, created_at DESC;
        """)
        
        rows = cur.fetchall()
        cur.close()
        conn.close()
        
        result = []
        for row in rows:
            # Public feed: only well-formed symbols (watchlists are per user; free text must not leak through here).
            if normalize_ticker(row[0]) != row[0]:
                continue
            result.append({
                "asset_symbol": row[0],
                "sentiment_score": row[1],
                "sentiment_label": row[2],
                "news_source": row[3],          # the graded headline text
                "created_at": row[4],           # when it was graded
                "news_provider": row[5],        # publisher, null for rows saved before this field existed
                "news_url": row[6],
                "news_published_at": row[7],
                # true: graded by Llama 3; false: the model was unavailable and neutral/50 is a placeholder;
                # null: not graded (no headline) or saved before this field existed
                "graded_ok": row[8],
                "no_news": bool(row[9]) or (row[3] in NO_NEWS_TEXTS),
            })
            
        return result
    except Exception as e:
        print(f"Error fetching data: {e}")
        raise HTTPException(status_code=503, detail="The sentiment feed is unavailable right now (database error).")

@app.get("/api/suggestions")
def get_suggestions(q: str):
    """Hits Yahoo's search API to get autocomplete ticker suggestions."""
    if not q:
        return []
        
    try:
        # Use curl_cffi to impersonate Chrome and bypass Yahoo's TLS blocks; params= encodes q (e.g. "a&region=IN")
        resp = requests.get("https://query2.finance.yahoo.com/v1/finance/search", params={"q": q[:100]},
                            impersonate="chrome", timeout=10)
        data = resp.json()
        quotes = data.get("quotes", [])
        
        results = []
        for quote in quotes:
            # We only care about equities/stocks/ETFs
            if "symbol" in quote and ("shortname" in quote or "longname" in quote):
                name = quote.get("shortname", quote.get("longname", quote["symbol"]))
                results.append({
                    "symbol": quote["symbol"],
                    "name": name,
                    "exchange": quote.get("exchange", "")
                })
        return results[:5]
    except Exception as e:
        print(f"Suggestion Error: {e}")
        raise HTTPException(status_code=503, detail="Suggestions are unavailable right now.")

class SummarizeRequest(BaseModel):
    url: str = Field(max_length=2048)

class SummarizeError(Exception):
    def __init__(self, status: int, message: str):
        self.status, self.message = status, message

SUMMARY_MAX_BYTES = 3_000_000
SUMMARY_MIN_CHARS = 300

def check_public_url(url: str):
    """Allow only http(s) URLs whose host resolves to public addresses (no loopback, private, link-local or cloud
    metadata addresses), so the summarizer can't be used to read internal services."""
    import ipaddress, socket
    from urllib.parse import urlsplit
    parts = urlsplit((url or "").strip())
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise SummarizeError(400, "Only http and https links can be summarized.")
    try:
        infos = socket.getaddrinfo(parts.hostname, parts.port or (443 if parts.scheme == "https" else 80),
                                   type=socket.SOCK_STREAM)
    except (socket.gaierror, UnicodeError, ValueError):
        raise SummarizeError(400, "That link's website couldn't be found.")
    for info in infos:
        ip = ipaddress.ip_address(info[4][0].split("%")[0])
        if getattr(ip, "ipv4_mapped", None):
            ip = ip.ipv4_mapped
        if not ip.is_global or ip.is_multicast:
            raise SummarizeError(400, "That link points to a private or local address, which can't be summarized.")

def fetch_article_html(url: str) -> str:
    """GET the page, following up to 3 redirects and checking every hop with check_public_url."""
    for _ in range(4):
        check_public_url(url)
        try:
            resp = requests.get(url, impersonate="chrome", allow_redirects=False, timeout=15)
        except Exception as e:
            print(f"Summarize fetch failed for {url}: {type(e).__name__}: {e}")
            raise SummarizeError(502, "The article's website didn't answer. Try again later.")
        if resp.status_code in (301, 302, 303, 307, 308) and resp.headers.get("location"):
            from urllib.parse import urljoin
            url = urljoin(url, resp.headers["location"])
            continue
        if resp.status_code >= 400:
            raise SummarizeError(502, f"The article's website answered with an error ({resp.status_code}).")
        return resp.content[:SUMMARY_MAX_BYTES].decode(resp.encoding or "utf-8", errors="replace")
    raise SummarizeError(502, "The link redirects too many times.")

def extract_article_text(html: str) -> str:
    """The article body: the <article> element's paragraphs when there is one, else the element holding the most
    paragraph text. Menus, scripts and page furniture are dropped and whitespace is collapsed."""
    from bs4 import BeautifulSoup
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup(["script", "style", "noscript", "nav", "header", "footer", "aside", "form", "svg", "button"]):
        tag.decompose()
    clean = lambda t: re.sub(r"\s+", " ", t).strip()
    def para_text(el):
        return " ".join(clean(p.get_text(" ")) for p in el.find_all("p") if len(clean(p.get_text(" "))) > 30)
    best = ""
    for art in soup.find_all("article"):
        t = para_text(art)
        if len(t) > len(best):
            best = t
    if len(best) < SUMMARY_MIN_CHARS:
        totals = {}
        for p in soup.find_all("p"):
            t = clean(p.get_text(" "))
            if len(t) > 30 and p.parent is not None:
                totals.setdefault(id(p.parent), [p.parent, 0])[1] += len(t)
        if totals:
            parent = max(totals.values(), key=lambda x: x[1])[0]
            t = para_text(parent)
            if len(t) > len(best):
                best = t
    return best

@app.post("/api/summarize")
def summarize_article(req: SummarizeRequest):
    try:
        article_text = extract_article_text(fetch_article_html(req.url))
        if len(article_text) < SUMMARY_MIN_CHARS:
            raise SummarizeError(422, "Couldn't find the article text on that page. It may be behind a paywall or "
                                      "built with scripts. Open the article to read it.")
        article_text = article_text[:4000]  # keeps the prompt within the model's context
    except SummarizeError as e:
        raise HTTPException(status_code=e.status, detail=e.message)

    prompt = f"""
        You are a financial analyst. Read the following article text and provide a comprehensive, 3-4 sentence summary of the key takeaways. Focus on what this means for the stock market and investors.

        Article Text:
        {article_text}
        
        Summary:
        """
    try:
        response = llama_client.chat(model='llama3', messages=[{'role': 'user', 'content': prompt}])
        summary = response['message']['content'].strip()
    except Exception as e:
        print(f"Summarize Error: {type(e).__name__}: {e}")
        raise HTTPException(status_code=503, detail="The summary model (Llama 3) isn't available right now. Try again later.")
    if not summary:
        raise HTTPException(status_code=502, detail="The model returned an empty summary. Try again.")
    return {"summary": summary}

# --- Auth Endpoints ---

class UserCreate(BaseModel):
    username: str = Field(max_length=1000)
    password: str = Field(max_length=1000)

USERNAME_RE = re.compile(r"^[A-Za-z0-9_.-]{3,32}$")

def find_user(db: Session, username: str):
    """Case-insensitive lookup; an exact match wins when older case-variant accounts exist."""
    matches = db.query(models.User).filter(func.lower(models.User.username) == username.lower()).all()
    exact = [u for u in matches if u.username == username]
    return (exact or matches or [None])[0]

@app.post("/api/register")
def register_user(user: UserCreate, db: Session = Depends(get_db)):
    username = user.username.strip()
    if not USERNAME_RE.match(username):
        raise HTTPException(status_code=400, detail="Username must be 3 to 32 characters: letters, numbers, dots, dashes or underscores.")
    if not 8 <= len(user.password.encode("utf-8")) <= 72:
        raise HTTPException(status_code=400, detail="Password must be 8 to 72 bytes long (at least 8 characters).")
    taken = HTTPException(status_code=409, detail="Username already registered")
    if find_user(db, username):
        raise taken
    db.add(models.User(username=username, hashed_password=auth.get_password_hash(user.password)))
    try:
        db.commit()
    except IntegrityError:  # registered by a concurrent request
        db.rollback()
        raise taken
    return {"message": "User created successfully"}

@app.post("/api/login")
def login(form_data: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    user = find_user(db, form_data.username.strip())
    # Unknown users get a bcrypt check too, so the response time doesn't reveal which usernames exist.
    ok = auth.verify_password(form_data.password, user.hashed_password if user else auth.DUMMY_HASH)
    if not user or not ok:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    
    access_token_expires = auth.timedelta(minutes=auth.ACCESS_TOKEN_EXPIRE_MINUTES)
    access_token = auth.create_access_token(
        data={"sub": user.username}, expires_delta=access_token_expires
    )
    return {"access_token": access_token, "token_type": "bearer", "username": user.username}

# --- Watchlist Endpoints ---

class WatchlistAdd(BaseModel):
    ticker: str
    name: str = Field(default="", max_length=200)
    # Optional, for idempotent clients: "add" or "remove" does exactly that. Without it the call toggles.
    action: Optional[Literal["add", "remove"]] = None

@app.get("/api/watchlist")
def get_watchlist(current_user: models.User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    items = []
    for wl in current_user.watchlists:
        change_percent = None
        
        data = get_cached_stock_data(wl.ticker)
        price = data["price"]
        prev_close = data["prev_close"]
        currency = data["currency"]
        
        if price and prev_close:
            change_percent = ((price - prev_close) / prev_close) * 100
            
        items.append({
            "id": wl.id,
            "ticker": wl.ticker,
            "name": wl.name,
            "price": price,
            "change_percent": change_percent,
            "currency": currency
        })
    return items

@app.post("/api/watchlist")
def toggle_watchlist(item: WatchlistAdd, current_user: models.User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    ticker = require_ticker(item.ticker)
    mine = db.query(models.Watchlist).filter(models.Watchlist.user_id == current_user.id)
    # Case-insensitive, so rows saved before symbols were normalised (e.g. "aapl") still match.
    same = mine.filter(func.upper(models.Watchlist.ticker) == ticker)
    existing = same.first()
    action = item.action or ("remove" if existing else "add")

    if action == "remove":
        same.delete(synchronize_session=False)
        db.commit()
        return {"message": "Removed from watchlist", "status": "removed"}

    if existing:
        return {"message": "Added to watchlist", "status": "added"}
    if mine.count() >= WATCHLIST_MAX:
        raise HTTPException(status_code=400, detail=f"Your watchlist is full ({WATCHLIST_MAX} stocks). Remove one to add another.")
    ticker, yahoo_name = require_known_ticker(ticker)
    name = item.name.strip() or yahoo_name
    db.add(models.Watchlist(user_id=current_user.id, ticker=ticker, name=name))
    try:
        db.commit()
    except IntegrityError:
        # Added by a concurrent request in the meantime: the result is the same.
        db.rollback()
    return {"message": "Added to watchlist", "status": "added"}

# --- Portfolio Endpoints ---

# Real, positive and below absurd values; NaN and infinity are refused.
Shares = Annotated[float, Field(gt=0, le=1e9, allow_inf_nan=False)]
Price = Annotated[float, Field(gt=0, le=1e7, allow_inf_nan=False)]

class PortfolioAdd(BaseModel):
    ticker: str
    shares: Shares
    purchase_date: str
    purchase_price: Price

class PortfolioValidate(BaseModel):
    ticker: str
    purchase_date: str
    purchase_price: Price

def parse_purchase_date(raw: str):
    import datetime as dt
    try:
        return dt.datetime.strptime((raw or "").strip(), "%Y-%m-%d").date()
    except ValueError:
        return None

@app.post("/api/portfolio/validate")
def validate_portfolio_price(item: PortfolioValidate):
    """Is the price within that day's low and high? The day must be a trading day: the bar Yahoo returns has to be
    for exactly that date (a weekend or holiday, including today before the market has traded, is refused)."""
    import datetime as dt
    ticker = require_ticker(item.ticker)
    day = parse_purchase_date(item.purchase_date)
    if day is None:
        return {"valid": False, "message": "Enter the purchase date as YYYY-MM-DD."}
    if day > dt.date.today() + dt.timedelta(days=1):  # a day of slack for time zones ahead of the server
        return {"valid": False, "message": "The purchase date can't be in the future."}
    try:
        # auto_adjust=False: the prices people actually paid, not split/dividend-adjusted ones.
        hist = yf.Ticker(ticker).history(start=day.isoformat(), end=(day + dt.timedelta(days=1)).isoformat(),
                                         auto_adjust=False, timeout=15)
    except Exception as e:
        print(f"Price check failed for {ticker} on {day}: {type(e).__name__}: {e}")
        return {"valid": False, "message": "The price couldn't be checked right now. Try again in a moment."}

    bar = None
    for ts, row in (hist.iterrows() if hist is not None else []):
        if getattr(ts, "date", lambda: None)() == day:
            bar = row
            break
    if bar is None:
        return {"valid": False, "message": f"No trading data found for this date: {day.isoformat()} wasn't a trading day for {ticker}."}

    low, high = finite_or_none(bar.get("Low")), finite_or_none(bar.get("High"))
    if low is None or high is None:
        return {"valid": False, "message": "No trading data found for this date."}
    # Prices are compared at the precision they are shown, so a price typed from the displayed range passes.
    if round(low, 2) - 1e-9 <= item.purchase_price <= round(high, 2) + 1e-9 or low <= item.purchase_price <= high:
        return {"valid": True, "message": "Price is valid for this date."}
    return {"valid": False, "message": f"Price must be between {low:.2f} and {high:.2f} for this date."}

@app.post("/api/portfolio")
def add_portfolio_item(item: PortfolioAdd, current_user: models.User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    ticker, name = require_known_ticker(item.ticker)
    validation = validate_portfolio_price(PortfolioValidate(ticker=ticker, purchase_date=item.purchase_date, purchase_price=item.purchase_price))
    if not validation["valid"]:
        raise HTTPException(status_code=400, detail=validation["message"])

    date_obj = parse_purchase_date(item.purchase_date)
    
    new_item = models.PortfolioItem(
        user_id=current_user.id, 
        ticker=ticker, 
        name=name,
        shares=item.shares,
        purchase_date=date_obj,
        purchase_price=item.purchase_price
    )
    db.add(new_item)
    db.commit()
    return {"message": "Added to portfolio"}

@app.get("/api/portfolio")
def get_portfolio(response: Response, current_user: models.User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    items, skipped = [], []
    for p in current_user.portfolio_items:
        shares, price = finite_or_none(p.shares), finite_or_none(p.purchase_price)
        if not shares or shares <= 0 or not price or price <= 0 or p.purchase_date is None:
            # Saved before input was validated (NaN, infinity, zero or negative): leave it out instead of failing.
            skipped.append(p.id)
            continue
        data = get_cached_stock_data(p.ticker)
            
        items.append({
            "id": p.id,
            "ticker": p.ticker,
            "name": p.name,
            "shares": shares,
            "purchase_date": p.purchase_date.strftime("%Y-%m-%d"),
            "purchase_price": price,
            "current_price": data["price"],
            "previous_close": data["prev_close"],
            "currency": data["currency"]
        })
    if skipped:
        print(f"Portfolio of user {current_user.id}: skipped {len(skipped)} invalid lot(s): {skipped}")
        response.headers["X-Skipped-Lots"] = ",".join(map(str, skipped))
    return items

class SellShares(BaseModel):
    shares: Shares

# Selling within this many shares of the whole lot sells all of it (0.1 + 0.2 must not leave 5.5e-17 shares behind).
SHARE_EPSILON = 1e-9

@app.post("/api/portfolio/{item_id}/sell")
def sell_portfolio_item(item_id: Annotated[int, PathParam(ge=1, le=2**31 - 1)], payload: SellShares, current_user: models.User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    # FOR UPDATE: a second sell of the same lot waits for the first to commit, then sees what is left (or 404).
    item = db.query(models.PortfolioItem).filter(
        models.PortfolioItem.id == item_id,
        models.PortfolioItem.user_id == current_user.id
    ).with_for_update().first()
    if not item:
        db.rollback()
        raise HTTPException(status_code=404, detail="Item not found")

    if payload.shares > item.shares + SHARE_EPSILON:
        have = item.shares
        db.rollback()
        raise HTTPException(status_code=400, detail=f"You only have {have:g} shares to remove.")
    if item.shares - payload.shares <= SHARE_EPSILON:
        db.delete(item)
    else:
        item.shares -= payload.shares

    db.commit()
    return {"message": "Shares updated"}

@app.delete("/api/portfolio/{item_id}")
def delete_portfolio_item(item_id: Annotated[int, PathParam(ge=1, le=2**31 - 1)], current_user: models.User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    # One DELETE statement: of two concurrent deletes, the second removes nothing and answers 404.
    deleted = db.query(models.PortfolioItem).filter(
        models.PortfolioItem.id == item_id,
        models.PortfolioItem.user_id == current_user.id
    ).delete(synchronize_session=False)
    db.commit()
    if deleted:
        return {"message": "Deleted"}
    raise HTTPException(status_code=404, detail="Item not found")

CHART_PERIODS = ("1d", "5d", "1mo", "3mo", "6mo", "ytd", "1y", "2y", "5y", "10y", "max")
NOT_FOUND = "No prices found for that symbol."

@app.get("/api/chart/{ticker}")
def get_chart(ticker: str, period: str = "1mo"):
    if period not in CHART_PERIODS:
        raise HTTPException(status_code=400, detail=f"Unknown chart period. Use one of: {', '.join(CHART_PERIODS)}.")
    ticker = normalize_ticker(ticker)
    if not ticker:
        raise HTTPException(status_code=404, detail=NOT_FOUND)
    try:
        stock = yf.Ticker(ticker)
        
        # Configure interval based on period
        interval = "1d"
        if period == "1d":
            interval = "5m"
        elif period == "5d":
            interval = "15m"
        elif period == "1mo" or period == "1y":
            interval = "1d"
        elif period == "5y":
            interval = "1wk"
            
        hist = stock.history(period=period, interval=interval)
        
        # Forward fill to handle holidays, then drop remaining NaNs
        hist = hist.ffill().dropna(subset=['Close'])
        chart_data = hist.reset_index().to_dict('records')
        
        formatted_chart = []
        for row in chart_data:
            # Depending on interval, Date could be Datetime or Date
            date_obj = row.get('Datetime', row.get('Date'))
            if period in ["1d", "5d"]:
                date_str = date_obj.strftime("%Y-%m-%d %H:%M") if hasattr(date_obj, 'strftime') else str(date_obj)
            else:
                date_str = date_obj.strftime("%Y-%m-%d") if hasattr(date_obj, 'strftime') else str(date_obj)
                
            formatted_chart.append({
                "Date": date_str,
                "Close": float(row['Close'])
            })
    except Exception as e:
        print(f"Chart Error for {ticker}: {e}")
        raise HTTPException(status_code=503, detail="Prices are unavailable right now. Try again in a moment.")
    if not formatted_chart:
        raise HTTPException(status_code=404, detail=NOT_FOUND)
    return formatted_chart

@app.get("/api/search/{ticker}")
def search_ticker(ticker: str):
    """Fetch real-time yfinance data and live sentiment for a searched ticker."""
    ticker = normalize_ticker(ticker)
    if not ticker:
        raise HTTPException(status_code=404, detail="Ticker not found or failed to fetch.")
    try:
        stock = yf.Ticker(ticker)
        info = stock.info or {}
        currency = info.get("currency", "USD")
        
        chart_data = []
        hist = stock.history(period="1d", interval="5m")
        hist = hist.ffill().dropna(subset=['Close'])
        chart_data = hist.reset_index().to_dict('records')
        
        formatted_chart = []
        for row in chart_data:
            date_obj = row.get('Datetime', row.get('Date'))
            date_str = date_obj.strftime("%Y-%m-%d %H:%M") if hasattr(date_obj, 'strftime') else str(date_obj)
            formatted_chart.append({
                "Date": date_str,
                "Close": float(row['Close'])
            })
            
        current_price = finite_or_none(info.get("currentPrice", info.get("regularMarketPrice")))
        if not current_price:
            current_price = formatted_chart[-1]["Close"] if formatted_chart else 0
        if not current_price and not formatted_chart:
            raise LookupError("no prices")  # unknown symbol: Yahoo has neither a quote nor bars

        return {
            "symbol": ticker.upper(),
            "name": info.get("shortName", ticker.upper()),
            "currency": currency,
            "current_price": current_price,
            "sentiments": [],
            "chart_data": formatted_chart
        }
    except Exception as e:
        print(f"Error fetching data for {ticker}: {e}")
        raise HTTPException(status_code=404, detail="Ticker not found or failed to fetch.")

@app.get("/api/search/{ticker}/sentiments")
def search_ticker_sentiments(ticker: str):
    """Fetch live sentiment for a searched ticker independently."""
    try:
        stock = yf.Ticker(ticker)
        
        # Fetch the top 6 news headlines
        headlines_data = []
        for item in (stock.news or [])[:6]:
            parsed = parse_news_item(item)
            if parsed["title"]:
                headlines_data.append(parsed)

        if not headlines_data:
            # Nothing to grade: return one flagged placeholder (same shape as before) without asking the model.
            return {
                "sentiments": [{"headline": f"No recent news for {ticker}.", "sentiment_label": "neutral",
                                "sentiment_score": 50, "url": "", "provider": None, "published_at": None,
                                "graded": False, "no_news": True}],
                "model_available": ollama_status() == "connected",
                "no_news": True,
            }

        headlines = [h['title'] for h in headlines_data]
            
        news_json = json.dumps(headlines)
        prompt = f"""
        You are a financial analyst. Analyze the following list of news headlines for the ticker: {ticker}.
        Grade EACH headline individually. Determine if each headline is bullish, bearish, or neutral, and provide a confidence score (1-100).
        
        Headlines: {news_json}
        
        You must respond ONLY with a valid JSON array of objects, one for each headline, in this exact format:
        [
            {{"headline": "Headline 1 text", "sentiment_label": "bullish", "sentiment_score": 85}},
            {{"headline": "Headline 2 text", "sentiment_label": "neutral", "sentiment_score": 50}}
        ]
        """
        
        model_available = True
        grades = []
        try:
            response = llama_client.chat(model='llama3', messages=[{'role': 'user', 'content': prompt}])
        except Exception as e:
            print(f"Llama 3 unavailable: {e}")
            model_available = False
        else:
            try:
                match = re.search(r'\[.*\]', response['message']['content'].strip(), re.DOTALL)
                if not match:
                    raise ValueError("No JSON array found")
                grades = json.loads(match.group(0))
            except Exception as e:
                print(f"Llama 3 answer could not be parsed: {e}")

        sentiments = []
        for i, h in enumerate(headlines_data):
            g = grades[i] if i < len(grades) and isinstance(grades[i], dict) else {}
            label = str(g.get("sentiment_label", "")).strip().lower()
            try:
                score = max(1, min(100, int(g.get("sentiment_score"))))
            except (TypeError, ValueError):
                score = None
            graded = label in ("bullish", "bearish", "neutral") and score is not None
            sentiments.append({
                "headline": h["title"],
                "sentiment_label": label if graded else "neutral",
                "sentiment_score": score if graded else 50,
                "url": h["url"],
                "provider": h["provider"],
                "published_at": h["published_at"],
                "graded": graded,      # false: placeholder neutral/50, not a real grade
                "no_news": False,
            })

        return {"sentiments": sentiments, "model_available": model_available, "no_news": False}
    except Exception as e:
        print(f"Error fetching sentiment for {ticker}: {e}")
        raise HTTPException(status_code=404, detail="Failed to fetch sentiment.")

# --- RAG Endpoints ---

from fastapi import File, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse

try:
    from . import rag
except Exception as e:  # a broken document stack disables the document routes only
    print(f"Document Q&A disabled: {type(e).__name__}: {e}")
    rag = None

RAG_DOWN = "Document Q&A isn't available on this server right now."

async def rag_ready():
    """503 unless the document stack (embedding model, vector store) is loaded; it loads on first use."""
    if rag is None:
        raise HTTPException(status_code=503, detail=RAG_DOWN)
    try:
        await run_in_threadpool(rag.ensure_ready)
    except rag.RagError as e:
        raise HTTPException(status_code=e.status, detail=e.message)

@app.post("/api/rag/ingest/manual")
async def rag_ingest_manual(file: UploadFile = File(...), ticker: str = None,
                            current_user: models.User = Depends(auth.get_current_user)):
    await rag_ready()
    try:
        return await rag.ingest_pdf(file, ticker, current_user.id)
    except rag.RagError as e:
        raise HTTPException(status_code=e.status, detail=e.message)
    except Exception as e:
        print(f"Error ingesting PDF: {type(e).__name__}: {e}")
        raise HTTPException(status_code=500, detail="The PDF couldn't be added. Try again later.")

def sse(generator):
    async def sse_format():
        async for chunk in generator():
            data_str = chunk.get("data", "")
            yield f"data: {data_str}\n\n"
    return StreamingResponse(sse_format(), media_type="text/event-stream")

@app.get("/api/rag/ingest/auto/us/{ticker}")
async def rag_ingest_auto_us(ticker: str, current_user: models.User = Depends(auth.get_current_user)):
    await rag_ready()
    return sse(await rag.auto_ingest_us_stream(ticker))

@app.get("/api/rag/ingest/auto/india/{ticker}")
async def rag_ingest_auto_india(ticker: str, current_user: models.User = Depends(auth.get_current_user)):
    await rag_ready()
    return sse(await rag.auto_ingest_india_stream(ticker))

class RAGQuery(BaseModel):
    query: str
    ticker: str = None

@app.post("/api/rag/query")
def rag_query(payload: RAGQuery, current_user: models.User = Depends(auth.get_current_user)):
    if rag is None:
        raise HTTPException(status_code=503, detail=RAG_DOWN)
    if not payload.query.strip():
        raise HTTPException(status_code=400, detail="Ask a question first.")
    try:
        return rag.query_documents(payload.query, payload.ticker, current_user.id)
    except rag.RagError as e:
        raise HTTPException(status_code=e.status, detail=e.message)
    except Exception as e:
        print(f"Error querying RAG: {type(e).__name__}: {e}")
        raise HTTPException(status_code=502, detail="The document service couldn't answer. Try again in a moment.")
