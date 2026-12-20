"""M1 / M2: concurrent sells and deletes of one lot, and float leftovers."""
import threading

import pytest
from fastapi.testclient import TestClient

from app import main


@pytest.fixture(autouse=True)
def price_always_valid(monkeypatch):
    monkeypatch.setattr(main, "validate_portfolio_price", lambda item: {"valid": True, "message": "ok"})


def add_lot(client, auth, shares):
    r = client.post("/api/portfolio", headers=auth,
                    json={"ticker": "AAPL", "shares": shares, "purchase_date": "2026-12-14", "purchase_price": 100})
    assert r.status_code == 200
    return client.get("/api/portfolio", headers=auth).json()[-1]["id"]


def run_parallel(n, fn):
    results, barrier = [None] * n, threading.Barrier(n)

    def worker(i):
        barrier.wait()
        results[i] = fn()

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(n)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    return results


def test_concurrent_sells_cannot_oversell(client, auth):
    lot = add_lot(client, auth, 10)
    with TestClient(main.app) as c2:
        codes = run_parallel(6, lambda: c2.post(f"/api/portfolio/{lot}/sell", headers=auth, json={"shares": 4}).status_code)
    assert sorted(codes) == [200, 200, 400, 400, 400, 400]
    (left,) = client.get("/api/portfolio", headers=auth).json()
    assert left["shares"] == pytest.approx(2)


def test_concurrent_sell_all_one_wins(client, auth):
    lot = add_lot(client, auth, 5)
    with TestClient(main.app) as c2:
        codes = run_parallel(4, lambda: c2.post(f"/api/portfolio/{lot}/sell", headers=auth, json={"shares": 5}).status_code)
    assert sorted(codes) == [200, 404, 404, 404]
    assert client.get("/api/portfolio", headers=auth).json() == []


def test_concurrent_delete_loser_gets_404(client, auth):
    lot = add_lot(client, auth, 5)
    with TestClient(main.app) as c2:
        codes = run_parallel(4, lambda: c2.delete(f"/api/portfolio/{lot}", headers=auth).status_code)
    assert sorted(codes) == [200, 404, 404, 404]


def test_float_leftover_sells_everything(client, auth):
    lot = add_lot(client, auth, 0.3)
    assert client.post(f"/api/portfolio/{lot}/sell", headers=auth, json={"shares": 0.1}).status_code == 200
    assert client.post(f"/api/portfolio/{lot}/sell", headers=auth, json={"shares": 0.2}).status_code == 200
    assert client.get("/api/portfolio", headers=auth).json() == []


def test_selling_slightly_more_than_held_within_tolerance(client, auth):
    lot = add_lot(client, auth, 0.1 + 0.2)  # 0.30000000000000004
    assert client.post(f"/api/portfolio/{lot}/sell", headers=auth, json={"shares": 0.3}).status_code == 200
    assert client.get("/api/portfolio", headers=auth).json() == []


def test_overselling_is_400(client, auth):
    lot = add_lot(client, auth, 1)
    r = client.post(f"/api/portfolio/{lot}/sell", headers=auth, json={"shares": 1.5})
    assert r.status_code == 400 and "1" in r.json()["detail"]
