import pytest

import main
from test_retention import insert

NEWS = {"title": "Apple beats estimates", "provider": "Reuters", "url": "https://example.com/apple",
        "published_at": "2026-12-20T09:30:00Z"}


@pytest.fixture
def one_asset(monkeypatch):
    monkeypatch.setattr(main, "get_dynamic_assets", lambda: ["AAPL"])
    monkeypatch.setattr(main, "yahoo_knows", lambda t: True)
    monkeypatch.setattr(main, "scrape_news", lambda t: dict(NEWS))
    monkeypatch.setattr(main.time, "sleep", lambda s: None)
    graded = []

    def fake_grade(asset, text):
        graded.append(text)
        return {"sentiment_label": "bullish", "sentiment_score": 80}, True

    monkeypatch.setattr(main, "analyze_sentiment", fake_grade)
    return graded


def rows(conn):
    cur = conn.cursor()
    cur.execute("SELECT news_source, graded_ok FROM sentiment_logs WHERE asset_symbol='AAPL' ORDER BY created_at, id;")
    out = cur.fetchall()
    cur.close()
    return out


def test_same_headline_is_not_regraded(db, one_asset):
    main.job()
    main.job()
    assert one_asset == [NEWS["title"]]  # the model was asked once
    assert rows(db) == [(NEWS["title"], True)]


def test_new_headline_is_graded(db, one_asset):
    insert(db, "AAPL", 3, "an older headline")
    main.job()
    assert one_asset == [NEWS["title"]]
    assert rows(db)[-1] == (NEWS["title"], True)


def test_placeholder_grade_is_retried(db, one_asset):
    # The last attempt fell back to neutral/50 (model offline): grade the same headline again.
    insert(db, "AAPL", 3, NEWS["title"], graded_ok=False)
    main.job()
    assert one_asset == [NEWS["title"]]
    assert rows(db) == [(NEWS["title"], False), (NEWS["title"], True)]


def test_old_identical_grade_survives_pruning(db, one_asset):
    insert(db, "AAPL", 90, NEWS["title"])
    main.job()
    main.save_to_db("GLD", {"sentiment_label": "neutral", "sentiment_score": 50}, "gld", graded_ok=True)
    assert one_asset == []
    assert rows(db) == [(NEWS["title"], True)]


def test_lookup_error_grades_as_usual(monkeypatch, one_asset):
    monkeypatch.setattr(main, "DATABASE_URL", "postgresql://invalid:invalid@127.0.0.1:1/none")
    monkeypatch.setattr(main, "save_to_db", lambda *a, **k: None)
    main.job()
    assert one_asset == [NEWS["title"]]
