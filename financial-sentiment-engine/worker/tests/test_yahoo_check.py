import pandas as pd
import pytest

import main


class FakeTicker:
    """Stands in for yf.Ticker: history() returns or raises whatever the test set up."""
    calls = []
    outcome = {}

    def __init__(self, symbol):
        self.symbol = symbol

    def history(self, **kwargs):
        FakeTicker.calls.append((self.symbol, kwargs))
        result = FakeTicker.outcome[self.symbol]
        if isinstance(result, Exception):
            raise result
        return result


PRICES = pd.DataFrame({"Close": [1.0, 2.0]})


@pytest.fixture(autouse=True)
def fake_yahoo(monkeypatch):
    FakeTicker.calls = []
    FakeTicker.outcome = {}
    monkeypatch.setattr(main.yf, "Ticker", FakeTicker)
    monkeypatch.setattr(main, "_ticker_checks", {})
    return FakeTicker


def test_known_ticker(fake_yahoo):
    fake_yahoo.outcome["AAPL"] = PRICES
    assert main.yahoo_knows("AAPL", now=0) is True
    assert fake_yahoo.calls[0][1]["timeout"] == main.YAHOO_TIMEOUT


def test_unknown_ticker_is_cached_for_an_hour(fake_yahoo):
    fake_yahoo.outcome["NOPE"] = pd.DataFrame()
    assert main.yahoo_knows("NOPE", now=0) is False
    assert main.yahoo_knows("NOPE", now=main.TICKER_CHECK_TTL - 1) is False
    assert len(fake_yahoo.calls) == 1  # not re-checked within the hour
    assert main.yahoo_knows("NOPE", now=main.TICKER_CHECK_TTL + 1) is False
    assert len(fake_yahoo.calls) == 2  # re-checked after it


def test_yahoo_missing_error_means_unknown(fake_yahoo):
    fake_yahoo.outcome["GONE"] = main.yf.exceptions.YFPricesMissingError("GONE", "")
    assert main.yahoo_knows("GONE", now=0) is False


def test_network_failure_is_not_cached(fake_yahoo):
    fake_yahoo.outcome["AAPL"] = ConnectionError("no route to host")
    assert main.yahoo_knows("AAPL", now=0) is None
    fake_yahoo.outcome["AAPL"] = PRICES
    assert main.yahoo_knows("AAPL", now=1) is True


def test_job_skips_unknown_tickers(fake_yahoo, monkeypatch):
    fake_yahoo.outcome.update({"AAPL": PRICES, "NOPE": pd.DataFrame()})
    monkeypatch.setattr(main, "get_dynamic_assets", lambda: ["AAPL", "NOPE"])
    monkeypatch.setattr(main.time, "sleep", lambda s: None)
    scraped, saved = [], []
    monkeypatch.setattr(main, "scrape_news", lambda t: scraped.append(t) or None)
    monkeypatch.setattr(main, "save_to_db", lambda asset, *a, **k: saved.append(asset))
    main.job()
    assert scraped == ["AAPL"]
    assert saved == ["AAPL"]


class FakeHTTPError(Exception):
    """Shaped like curl_cffi's HTTPError: carries the response."""
    def __init__(self, status):
        super().__init__(f"HTTP Error {status}: ")
        self.response = type("Response", (), {"status_code": status})()


def test_yahoo_404_means_unknown_and_is_cached(fake_yahoo):
    fake_yahoo.outcome["ZZZZQQQX"] = FakeHTTPError(404)
    assert main.yahoo_knows("ZZZZQQQX", now=0) is False
    assert main.yahoo_knows("ZZZZQQQX", now=10) is False
    assert len(fake_yahoo.calls) == 1


def test_yahoo_server_error_is_not_cached(fake_yahoo):
    fake_yahoo.outcome["AAPL"] = FakeHTTPError(503)
    assert main.yahoo_knows("AAPL", now=0) is None
    assert main.yahoo_knows("AAPL", now=1) is None
    assert len(fake_yahoo.calls) == 2
