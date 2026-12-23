import main


def insert(conn, asset, minutes_ago, headline, graded_ok=True):
    cur = conn.cursor()
    cur.execute("""
        INSERT INTO sentiment_logs (asset_symbol, sentiment_score, sentiment_label, news_source, graded_ok, created_at)
        VALUES (%s, 70, 'bullish', %s, %s, NOW() - %s * INTERVAL '1 minute') RETURNING id;
    """, (asset, headline, graded_ok, minutes_ago))
    row_id = cur.fetchone()[0]
    cur.close()
    return row_id


def remaining(conn):
    cur = conn.cursor()
    cur.execute("SELECT asset_symbol, news_source FROM sentiment_logs ORDER BY asset_symbol, created_at;")
    rows = cur.fetchall()
    cur.close()
    return rows


def test_prune_keeps_newest_row_per_asset(db):
    insert(db, "AAPL", 120, "aapl old")
    insert(db, "AAPL", 60, "aapl newest but old")
    insert(db, "GLD", 30, "gld old")
    insert(db, "GLD", 5, "gld recent")
    insert(db, "GLD", 1, "gld newest")
    insert(db, "MSFT", 600, "msft only row, very old")
    cur = db.cursor()
    deleted = main.prune_old_logs(cur)
    cur.close()
    assert deleted == 2
    assert remaining(db) == [
        ("AAPL", "aapl newest but old"),
        ("GLD", "gld recent"),
        ("GLD", "gld newest"),
        ("MSFT", "msft only row, very old"),
    ]


def test_prune_ties_keep_one_row(db):
    # Two rows with the same timestamp: one (the higher id) survives.
    cur = db.cursor()
    cur.execute("""
        INSERT INTO sentiment_logs (asset_symbol, sentiment_score, sentiment_label, news_source, created_at)
        VALUES ('TIE', 50, 'neutral', 'a', NOW() - INTERVAL '1 hour'),
               ('TIE', 50, 'neutral', 'b', NOW() - INTERVAL '1 hour');
    """)
    main.prune_old_logs(cur)
    cur.close()
    assert remaining(db) == [("TIE", "b")]


def test_save_to_db_keeps_last_grade_of_other_assets(db):
    # Saving one asset prunes the table, but must not wipe another asset's only (old) grade.
    insert(db, "AAPL", 45, "aapl last good grade")
    main.save_to_db("GLD", {"sentiment_label": "bearish", "sentiment_score": 30}, "gld headline",
                    news={"provider": "Reuters", "url": "https://example.com/a", "published_at": "2026-12-20T10:00:00Z"},
                    graded_ok=True)
    assert remaining(db) == [("AAPL", "aapl last good grade"), ("GLD", "gld headline")]
    cur = db.cursor()
    cur.execute("SELECT news_provider, news_url, news_published_at IS NOT NULL, graded_ok, no_news FROM sentiment_logs WHERE asset_symbol='GLD';")
    assert cur.fetchone() == ("Reuters", "https://example.com/a", True, True, False)
    cur.close()


def test_prune_keeps_last_real_grade_through_a_model_outage(db):
    # The model was down for the last 30 minutes: the newest rows are ungraded placeholders.
    insert(db, "TSLA", 90, "tsla older grade")
    insert(db, "TSLA", 60, "tsla last real grade")
    insert(db, "TSLA", 30, "tsla placeholder old", graded_ok=False)
    insert(db, "TSLA", 15, "tsla placeholder newer", graded_ok=False)
    insert(db, "TSLA", 12, "tsla placeholder newest", graded_ok=False)
    insert(db, "NVDA", 40, "nvda never graded", graded_ok=False)
    insert(db, "NVDA", 20, "nvda never graded, newest", graded_ok=False)
    cur = db.cursor()
    deleted = main.prune_old_logs(cur)
    cur.close()
    assert deleted == 4
    assert remaining(db) == [
        ("NVDA", "nvda never graded, newest"),
        ("TSLA", "tsla last real grade"),
        ("TSLA", "tsla placeholder newest"),
    ]
