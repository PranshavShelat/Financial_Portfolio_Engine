import main
from conftest import add_tickers


def test_defaults_only_when_tables_missing(db):
    # Fresh database: the API has not created watchlists or portfolio_items yet.
    assert main.get_dynamic_assets() == main.DEFAULT_ASSETS


def test_defaults_when_database_unreachable(monkeypatch):
    monkeypatch.setattr(main, "DATABASE_URL", "postgresql://invalid:invalid@127.0.0.1:1/none")
    assert main.get_dynamic_assets() == main.DEFAULT_ASSETS


def test_watchlist_and_portfolio_are_unioned(ticker_tables):
    add_tickers(ticker_tables, "watchlists", ["AAPL", "MSFT"])
    add_tickers(ticker_tables, "portfolio_items", ["MSFT", "TSLA"])
    assets = main.get_dynamic_assets()
    assert assets[:len(main.DEFAULT_ASSETS)] == main.DEFAULT_ASSETS
    assert sorted(assets[len(main.DEFAULT_ASSETS):]) == ["AAPL", "MSFT", "TSLA"]


def test_portfolio_only_ticker_is_graded(ticker_tables):
    add_tickers(ticker_tables, "portfolio_items", ["RELIANCE.NS"])
    assert "RELIANCE.NS" in main.get_dynamic_assets()


def test_only_one_table_exists(db):
    cur = db.cursor()
    cur.execute("CREATE TABLE watchlists (id SERIAL PRIMARY KEY, ticker VARCHAR NOT NULL);")
    cur.execute("INSERT INTO watchlists (ticker) VALUES ('NVDA');")
    cur.close()
    assert "NVDA" in main.get_dynamic_assets()


def test_tickers_are_normalised_and_deduplicated(ticker_tables):
    add_tickers(ticker_tables, "watchlists", [" aapl ", "AAPL", "gld"])
    add_tickers(ticker_tables, "portfolio_items", ["Aapl"])
    assets = main.get_dynamic_assets()
    assert assets.count("AAPL") == 1
    assert assets.count("GLD") == 1  # GLD is also a default
    assert " aapl " not in assets and "Aapl" not in assets


BAD_TICKERS = ["", "   ", "'; DROP TABLE users;--", "../../etc", "A" * 5000, "AAPL MSFT", "AAPL\nMSFT", "<script>"]


def test_invalid_tickers_are_ignored(ticker_tables):
    add_tickers(ticker_tables, "watchlists", BAD_TICKERS + ["aapl"])
    add_tickers(ticker_tables, "portfolio_items", ["brk.b", "btc-usd", "^gspc", "es=f"])
    assets = main.get_dynamic_assets()
    assert sorted(assets[len(main.DEFAULT_ASSETS):]) == ["AAPL", "BRK.B", "BTC-USD", "ES=F", "^GSPC"]
    assert all(main.is_valid_ticker(a) for a in assets)
    assert all(len(a) <= 20 for a in assets)


def test_ticker_pattern():
    for good in ["AAPL", "^NSEI", "NQ=F", "BANKBEES.NS", "BRK-B", "A" * 20, "7203.T"]:
        assert main.is_valid_ticker(good), good
    for bad in BAD_TICKERS + ["aapl", "A" * 21, "AAPL\n", "AAPL;"]:
        assert not main.is_valid_ticker(bad), bad
