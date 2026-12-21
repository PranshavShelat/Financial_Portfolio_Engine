"""M3 / M4: watchlist toggle with an optional explicit action, races, ticker validation, the 50 cap, and the public
feed only showing well-formed symbols."""
import threading

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app import main
from app.database import engine


def post(client, auth, **body):
    return client.post("/api/watchlist", headers=auth, json={"name": "", **body})


def tickers(client, auth):
    return [w["ticker"] for w in client.get("/api/watchlist", headers=auth).json()]


def test_toggle_still_works(client, auth):
    assert post(client, auth, ticker="AAPL", name="Apple").json()["status"] == "added"
    assert post(client, auth, ticker="AAPL", name="Apple").json()["status"] == "removed"
    assert tickers(client, auth) == []


def test_explicit_actions_are_idempotent(client, auth):
    for _ in range(2):
        assert post(client, auth, ticker="AAPL", action="add").json()["status"] == "added"
    assert tickers(client, auth) == ["AAPL"]
    for _ in range(2):
        assert post(client, auth, ticker="AAPL", action="remove").json()["status"] == "removed"
    assert tickers(client, auth) == []


def test_ticker_is_normalised_and_named(client, auth):
    assert post(client, auth, ticker="  aapl ").status_code == 200
    (w,) = client.get("/api/watchlist", headers=auth).json()
    assert (w["ticker"], w["name"]) == ("AAPL", "Apple Inc.")
    assert post(client, auth, ticker="AAPL", action="remove").status_code == 200


@pytest.mark.parametrize("bad", ["", "   ", "AAPL; DROP", "<script>", "A" * 21, "ÄPPLE", "my secret note"])
def test_malformed_ticker_is_400(client, auth, bad):
    r = post(client, auth, ticker=bad)
    assert r.status_code == 400 and "ticker" in r.json()["detail"].lower()


def test_unknown_ticker_is_400(client, auth):
    r = post(client, auth, ticker="ZZZZQ")
    assert r.status_code == 400 and "Couldn't find ZZZZQ" in r.json()["detail"]


def test_watchlist_cap(client, auth, monkeypatch):
    monkeypatch.setattr(main, "lookup_ticker", lambda t: t)
    for i in range(main.WATCHLIST_MAX):
        assert post(client, auth, ticker=f"T{i}").status_code == 200
    r = post(client, auth, ticker="ONEMORE")
    assert r.status_code == 400 and "full" in r.json()["detail"]
    assert post(client, auth, ticker="T0", action="remove").status_code == 200
    assert post(client, auth, ticker="ONEMORE").status_code == 200


def test_concurrent_adds_do_not_500(client, auth):
    barrier, codes = threading.Barrier(5), []

    def go():
        barrier.wait()
        codes.append(c2.post("/api/watchlist", headers=auth, json={"ticker": "MSFT", "name": "", "action": "add"}).status_code)

    with TestClient(main.app) as c2:
        threads = [threading.Thread(target=go) for _ in range(5)]
        [t.start() for t in threads]
        [t.join() for t in threads]
    assert codes == [200] * 5
    assert tickers(client, auth) == ["MSFT"]


def test_public_feed_hides_malformed_symbols(client):
    with engine.begin() as c:
        for sym in ["AAPL", "my private note", "<b>x</b>"]:
            c.execute(text("INSERT INTO sentiment_logs (asset_symbol, sentiment_score, sentiment_label, news_source) "
                           "VALUES (:s, 50, 'neutral', 'h')"), {"s": sym})
    assert [r["asset_symbol"] for r in client.get("/api/sentiments").json()] == ["AAPL"]


def test_portfolio_add_rejects_unknown_ticker(client, auth, monkeypatch):
    monkeypatch.setattr(main, "validate_portfolio_price", lambda item: {"valid": True, "message": "ok"})
    r = client.post("/api/portfolio", headers=auth,
                    json={"ticker": "ZZZZQ", "shares": 1, "purchase_date": "2026-12-14", "purchase_price": 10})
    assert r.status_code == 400 and "Couldn't find" in r.json()["detail"]
    r = client.post("/api/portfolio", headers=auth,
                    json={"ticker": " msft ", "shares": 1, "purchase_date": "2026-12-14", "purchase_price": 10})
    assert r.status_code == 200
    assert client.get("/api/portfolio", headers=auth).json()[0]["ticker"] == "MSFT"
