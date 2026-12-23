"""L1-L3, L5: real statuses for unknown tickers, bad periods, outages and out-of-range ids; suggestions encode q."""
import pandas as pd
import pytest

from app import main


class FakeTicker:
    def __init__(self, symbol):
        self.symbol = symbol

    @property
    def info(self):
        return {"currentPrice": 100.0, "shortName": "Apple"} if self.symbol == "AAPL" else {}

    def history(self, period=None, interval=None, **kw):
        if self.symbol == "DOWN":
            raise RuntimeError("Yahoo is down")
        if self.symbol != "AAPL":
            return pd.DataFrame({"Close": []})
        idx = pd.DatetimeIndex([pd.Timestamp("2026-12-14 10:00", tz="America/New_York")], name="Datetime")
        return pd.DataFrame({"Close": [100.0]}, index=idx)


@pytest.fixture(autouse=True)
def fake_yf(monkeypatch):
    monkeypatch.setattr(main.yf, "Ticker", FakeTicker)


def test_chart(client):
    assert client.get("/api/chart/AAPL?period=1mo").status_code == 200
    assert client.get("/api/chart/AAPL?period=bogus").status_code == 400
    assert client.get("/api/chart/AAPL?period=").status_code == 400
    assert client.get("/api/chart/ZZZZQ").status_code == 404
    assert client.get("/api/chart/DOWN").status_code == 503


@pytest.mark.parametrize("t", ["ZZZZQ", "AAPL' OR 1=1--", "%E2%82%AC"])
def test_search_unknown_is_404(client, t):
    assert client.get(f"/api/search/{t}").status_code == 404


def test_search_known(client):
    r = client.get("/api/search/aapl")
    assert r.status_code == 200 and r.json()["current_price"] == 100.0


def test_feed_db_error_is_503(client, monkeypatch):
    def boom(*a, **k):
        raise main.psycopg2.OperationalError("db down")
    monkeypatch.setattr(main.psycopg2, "connect", boom)
    assert client.get("/api/sentiments").status_code == 503


def test_huge_item_id_is_400_not_500(client, auth):
    r = client.post("/api/portfolio/99999999999999999999/sell", headers=auth, json={"shares": 1})
    assert r.status_code == 400
    assert client.delete("/api/portfolio/0", headers=auth).status_code == 400


def test_suggestions_encode_query(client, monkeypatch):
    seen = {}

    class R:
        def json(self):
            return {"quotes": [{"symbol": "T", "shortname": "AT&T"}]}

    def get(url, params=None, **kw):
        seen.update(url=url, params=params)
        return R()
    monkeypatch.setattr(main.requests, "get", get)
    assert client.get("/api/suggestions", params={"q": "a&region=IN"}).json()[0]["symbol"] == "T"
    assert seen["params"] == {"q": "a&region=IN"} and "?" not in seen["url"]

    def down(*a, **k):
        raise ConnectionError("x")
    monkeypatch.setattr(main.requests, "get", down)
    assert client.get("/api/suggestions", params={"q": "ap"}).status_code == 503
