import main


def test_migration_creates_asset_created_index_and_is_idempotent(db):
    main.migrate()  # second run (the db fixture already ran it once) must not fail
    cur = db.cursor()
    cur.execute("SELECT indexdef FROM pg_indexes WHERE tablename = 'sentiment_logs' AND indexname = 'idx_sentiment_logs_asset_created';")
    row = cur.fetchone()
    cur.close()
    assert row is not None
    assert "(asset_symbol, created_at DESC)" in row[0]
