"""H3: shares and prices must be real, positive and sane; old NaN/inf rows never break GET /api/portfolio."""
import datetime

import pytest
from sqlalchemy import text

from app import main
from app.database import engine

OK_LOT = {"ticker": "AAPL", "shares": 2, "purchase_date": "2026-12-14", "purchase_price": 100}


@pytest.fixture(autouse=True)
def price_always_valid(monkeypatch):
    monkeypatch.setattr(main, "validate_portfolio_price", lambda item: {"valid": True, "message": "ok"})


# Python's json module writes NaN/Infinity literals, which Starlette's parser accepts.
@pytest.mark.parametrize("field,value", [
    ("shares", "NaN"), ("shares", "Infinity"), ("shares", "-Infinity"), ("shares", "0"), ("shares", "-1"),
    ("shares", "1e12"), ("purchase_price", "NaN"), ("purchase_price", "0"), ("purchase_price", "-5"),
    ("purchase_price", "1e300"),
])
def test_bad_numbers_are_400(client, auth, field, value):
    body = dict(OK_LOT)
    body[field] = "__X__"
    raw = __import__("json").dumps(body).replace('"__X__"', value)
    r = client.post("/api/portfolio", headers={**auth, "Content-Type": "application/json"}, content=raw)
    assert r.status_code == 400, r.text
    assert isinstance(r.json()["detail"], str)


def test_good_lot_is_saved(client, auth):
    assert client.post("/api/portfolio", headers=auth, json=OK_LOT).status_code == 200
    (lot,) = client.get("/api/portfolio", headers=auth).json()
    assert lot["shares"] == 2 and lot["purchase_price"] == 100


@pytest.mark.parametrize("value", ["NaN", "Infinity", "0", "-3", "1e12"])
def test_sell_rejects_bad_numbers(client, auth, value):
    client.post("/api/portfolio", headers=auth, json=OK_LOT)
    (lot,) = client.get("/api/portfolio", headers=auth).json()
    r = client.post(f"/api/portfolio/{lot['id']}/sell", headers={**auth, "Content-Type": "application/json"},
                    content='{"shares": %s}' % value)
    assert r.status_code == 400


def test_existing_nan_and_inf_rows_are_skipped(client, auth):
    client.post("/api/portfolio", headers=auth, json=OK_LOT)
    with engine.begin() as c:
        uid = c.execute(text("SELECT id FROM users WHERE username = 'alice'")).scalar()
        for shares, price in [("NaN", 100), ("Infinity", 100), (1, "NaN"), (-1, 10)]:
            c.execute(text("INSERT INTO portfolio_items (user_id, ticker, name, shares, purchase_date, purchase_price) "
                           "VALUES (:u, 'MSFT', 'Microsoft', CAST(:s AS float), :d, CAST(:p AS float))"),
                      {"u": uid, "s": str(shares), "p": str(price), "d": datetime.date(2026, 12, 14)})
    r = client.get("/api/portfolio", headers=auth)
    assert r.status_code == 200
    assert [x["ticker"] for x in r.json()] == ["AAPL"]
    assert len(r.headers["X-Skipped-Lots"].split(",")) == 4


def test_nan_quote_does_not_break_json(client, auth, monkeypatch):
    client.post("/api/portfolio", headers=auth, json=OK_LOT)
    monkeypatch.setattr(main, "get_cached_stock_data",
                        lambda t: {"price": main.finite_or_none(float("nan")), "prev_close": None, "currency": "USD", "name": t})
    r = client.get("/api/portfolio", headers=auth)
    assert r.status_code == 200 and r.json()[0]["current_price"] is None
