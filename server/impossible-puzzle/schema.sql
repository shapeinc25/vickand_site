CREATE TABLE IF NOT EXISTS rounds (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  day TEXT NOT NULL,
  player TEXT NOT NULL,
  n INTEGER NOT NULL,
  started INTEGER NOT NULL,
  moves INTEGER,
  ms INTEGER
);
CREATE INDEX IF NOT EXISTS rounds_day ON rounds (scope, day, player);
