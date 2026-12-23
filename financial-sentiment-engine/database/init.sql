-- database/init.sql
CREATE TABLE IF NOT EXISTS sentiment_logs (
    id SERIAL PRIMARY KEY,
    asset_symbol VARCHAR(50) NOT NULL,
    sentiment_score INTEGER NOT NULL,
    sentiment_label VARCHAR(20) NOT NULL,
    news_source TEXT,                       -- the headline text that was graded
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    news_provider TEXT,                     -- publisher shown by Yahoo Finance, e.g. "Reuters"
    news_url TEXT,                          -- link to the article
    news_published_at TIMESTAMP WITH TIME ZONE,
    graded_ok BOOLEAN,                      -- true: Llama 3 graded it; false: model unavailable, neutral/50 is a placeholder
    no_news BOOLEAN DEFAULT FALSE           -- true: no headline was found, nothing was graded
);
-- Latest row per asset (the feed's DISTINCT ON) and the worker's retention clean-up.
CREATE INDEX IF NOT EXISTS sentiment_logs_asset_created_idx ON sentiment_logs (asset_symbol, created_at DESC);
-- Databases created before these columns existed are upgraded by the worker and the API at startup
-- (ALTER TABLE ... ADD COLUMN IF NOT EXISTS), so existing rows are kept.


