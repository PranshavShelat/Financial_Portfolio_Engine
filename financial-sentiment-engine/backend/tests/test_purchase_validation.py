"""M7: the purchase price is checked against that exact day's unadjusted bar; non-trading days are refused and
errors are clean messages."""
import datetime as dt

import pandas as pd
import pytest

from app import main

calls = []


class FakeTicker:
    """History with one bar per weekday in Dec 2026, low 90 / high 110, in New York time."""
    def __init__(self, symbol):
        self.symbol = symbol

    def history(self, start, end, **kw):
        calls.append(kw)
        if self.symbol == "BOOM":
            raise RuntimeError("HTTPSConnectionPool(host='query2.finance.yahoo.com'): internal detail")
        day = dt.date.fromisoformat(start)
        # Yahoo sometimes returns the previous session's bar for a non-trading day: simulate that.
        while day.weekday() >= 5:
            day -= dt.timedelta(days=1)
        idx = pd.DatetimeIndex([pd.Timestamp(day).tz_localize("America/New_York")])
        return pd.DataFrame({"Low": [90.0], "High": [110.0], "Close": [100.0]}, index=idx)


@pytest.fixture(autouse=True)
def fake_yf(monkeypatch):
    calls.clear()
    monkeypatch.setattr(main.yf, "Ticker", FakeTicker)


def check(client, date, price=100.0, ticker="AAPL"):
    r = client.post("/api/portfolio/validate", json={"ticker": ticker, "purchase_date": date, "purchase_price": price})
    assert r.status_code == 200, r.text
    return r.json()


def test_trading_day_in_range(client):
    assert check(client, "2026-12-14")["valid"] is True
    assert calls[0]["auto_adjust"] is False


def test_out_of_range(client):
    res = check(client, "2026-12-14", price=120)
    assert res == {"valid": False, "message": "Price must be between 90.00 and 110.00 for this date."}


@pytest.mark.parametrize("weekend", ["2026-12-19", "2026-12-20"])
def test_weekend_is_refused_even_if_yahoo_returns_friday(client, weekend):
    res = check(client, weekend)
    assert res["valid"] is False and res["message"].startswith("No trading data found for this date")


def test_future_and_bad_dates(client):
    future = (dt.date.today() + dt.timedelta(days=10)).isoformat()
    assert "future" in check(client, future)["message"]
    assert "YYYY-MM-DD" in check(client, "14/12/2026")["message"]


def test_errors_are_clean(client):
    res = check(client, "2026-12-14", ticker="BOOM")
    assert res["valid"] is False and "HTTPSConnectionPool" not in res["message"]


def test_add_uses_same_check(client, auth):
    r = client.post("/api/portfolio", headers=auth,
                    json={"ticker": "AAPL", "shares": 1, "purchase_date": "2026-12-19", "purchase_price": 100})
    assert r.status_code == 400 and r.json()["detail"].startswith("No trading data found for this date")
