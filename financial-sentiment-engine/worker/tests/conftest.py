"""Shared fixtures for the worker tests.

Database tests need a throwaway Postgres: set TEST_DATABASE_URL to a database whose name ends in "test"
(the fixtures drop and recreate tables in it). Without it those tests are skipped; the rest still run.
Yahoo and Ollama are always mocked, so no test touches the network.
"""
import os
import sys
from urllib.parse import urlparse

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

TEST_DATABASE_URL = os.getenv("TEST_DATABASE_URL")
os.environ["DATABASE_URL"] = TEST_DATABASE_URL or "postgresql://invalid:invalid@127.0.0.1:1/none"
os.environ.setdefault("OLLAMA_HOST", "http://127.0.0.1:1")

import main  # noqa: E402
import psycopg2  # noqa: E402


def _is_throwaway(url):
    return bool(url) and urlparse(url).path.lstrip("/").endswith("test")


@pytest.fixture
def db():
    """A connection to the throwaway database with empty watchlists, portfolio_items and sentiment_logs."""
    if not _is_throwaway(TEST_DATABASE_URL):
        pytest.skip("set TEST_DATABASE_URL to a throwaway database whose name ends in 'test'")
    conn = psycopg2.connect(TEST_DATABASE_URL)
    conn.autocommit = True
    cur = conn.cursor()
    cur.execute("DROP TABLE IF EXISTS watchlists, portfolio_items, sentiment_logs;")
    cur.execute(main.MIGRATION)
    cur.close()
    yield conn
    conn.close()


@pytest.fixture
def ticker_tables(db):
    """Create the API's watchlists and portfolio_items tables (only the columns the worker reads matter)."""
    cur = db.cursor()
    cur.execute("CREATE TABLE watchlists (id SERIAL PRIMARY KEY, user_id INTEGER, ticker VARCHAR NOT NULL, name VARCHAR NOT NULL DEFAULT '');")
    cur.execute("CREATE TABLE portfolio_items (id SERIAL PRIMARY KEY, user_id INTEGER, ticker VARCHAR NOT NULL, name VARCHAR NOT NULL DEFAULT '');")
    cur.close()
    return db


def add_tickers(conn, table, tickers):
    cur = conn.cursor()
    for t in tickers:
        cur.execute(f"INSERT INTO {table} (user_id, ticker) VALUES (1, %s);", (t,))
    cur.close()
