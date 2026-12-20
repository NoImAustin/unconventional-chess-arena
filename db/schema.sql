-- Turso schema for Unconventional Chess Arena feedback.
-- Apply once after creating the database:
--   turso db shell <your-db-name> < db/schema.sql
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT,
  message TEXT,
  rating INTEGER,
  created_at TEXT
);

-- Reading feedback (Turso CLI):
--   turso db shell <your-db-name> "SELECT id, name, rating, message, created_at FROM feedback ORDER BY id DESC LIMIT 50;"
-- Or in the Turso dashboard: app.turso.io -> databases -> uca-feedback -> Data

-- Accounts (auth store creates/migrates this itself; token_version bumps on
-- password change so previously issued tokens are revoked)
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT,
  email TEXT UNIQUE,
  pass_hash TEXT,
  salt TEXT,
  stats TEXT,
  created_at TEXT,
  token_version INTEGER DEFAULT 0
);

-- Lightweight product analytics (page views, games, signups — free tier friendly)
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT,
  meta TEXT,
  created_at TEXT
);

-- Handy analytics queries:
--   SELECT type, COUNT(*) c FROM events GROUP BY type ORDER BY c DESC;
--   SELECT substr(created_at,1,10) day, COUNT(*) c FROM events GROUP BY day ORDER BY day DESC LIMIT 14;
--   SELECT json_extract(meta,'$.botId') bot, COUNT(*) c FROM events WHERE type='game_started' GROUP BY bot ORDER BY c DESC LIMIT 10;
