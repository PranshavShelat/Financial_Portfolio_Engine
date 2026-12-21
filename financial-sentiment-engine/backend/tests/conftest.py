"""Test setup. The suite needs a throwaway PostgreSQL database (it drops and recreates the tables):

    TEST_DATABASE_URL=postgresql://user:pass@host:5432/fse_test pytest backend/tests

REDIS_URL is optional (TEST_REDIS_URL). Yahoo Finance, Ollama and Gemini are never called: the tests replace the
helpers that would reach them. See "Running tests" in the README.
"""
import os
import sys

import pytest

TEST_DB = os.getenv("TEST_DATABASE_URL")
if not TEST_DB:
    pytest.exit("Set TEST_DATABASE_URL to a throwaway PostgreSQL database (see the README).", returncode=2)

os.environ["DATABASE_URL"] = TEST_DB
if os.getenv("TEST_REDIS_URL"):
    os.environ["REDIS_URL"] = os.environ["TEST_REDIS_URL"]
else:
    os.environ.pop("REDIS_URL", None)
os.environ.setdefault("JWT_SECRET", "test-secret-not-for-production")
os.environ["OLLAMA_HOST"] = "http://127.0.0.1:9"  # nothing listens there: the model is "unreachable"
os.environ.pop("GEMINI_API", None)

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import httpx  # noqa: E402

# Starlette 0.36 (pinned by fastapi 0.110) passes app= to httpx.Client, which httpx 0.28 removed. Its TestClient
# also passes its own transport, so the argument can be dropped.
_httpx_init = httpx.Client.__init__
if "app" not in _httpx_init.__code__.co_varnames:
    def _init(self, *args, app=None, **kwargs):
        _httpx_init(self, *args, **kwargs)
    httpx.Client.__init__ = _init

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app import main, models  # noqa: E402
from app.database import engine  # noqa: E402

KNOWN = {"AAPL": "Apple Inc.", "MSFT": "Microsoft Corporation", "RELIANCE.NS": "Reliance Industries", "^NSEI": "NIFTY 50"}


@pytest.fixture(autouse=True)
def clean_db():
    with engine.begin() as c:
        c.execute(text("TRUNCATE watchlists, portfolio_items, users, sentiment_logs RESTART IDENTITY CASCADE"))
    if main.redis_client:
        main.redis_client.flushdb()
    yield


@pytest.fixture(autouse=True)
def fake_market(monkeypatch):
    """Yahoo stand-ins: KNOWN tickers exist and trade at 100."""
    def stock_data(ticker):
        return {"price": 100.0, "prev_close": 99.0, "currency": "USD", "name": KNOWN.get(ticker, ticker)}
    monkeypatch.setattr(main, "get_cached_stock_data", stock_data)
    monkeypatch.setattr(main, "lookup_ticker", lambda t: KNOWN.get(t), raising=False)
    yield


@pytest.fixture
def client():
    with TestClient(main.app) as c:
        yield c


def register(client, username="alice", password="correct horse"):
    return client.post("/api/register", json={"username": username, "password": password})


def login(client, username="alice", password="correct horse"):
    return client.post("/api/login", data={"username": username, "password": password})


@pytest.fixture
def auth(client):
    """Headers of a freshly registered user."""
    assert register(client).status_code == 200
    r = login(client)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}
