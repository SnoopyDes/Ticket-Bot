-- Safe to run again on an existing dashboard database.
CREATE TABLE IF NOT EXISTS bot_status (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  report TEXT NOT NULL,
  seen_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rule_sets (
  guild_id TEXT PRIMARY KEY,
  version TEXT NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  initialized INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS rules (
  guild_id TEXT NOT NULL REFERENCES rule_sets(guild_id),
  id TEXT NOT NULL,
  keyword TEXT NOT NULL,
  keyword_fold TEXT NOT NULL,
  response TEXT NOT NULL,
  match_type TEXT NOT NULL,
  active INTEGER NOT NULL,
  PRIMARY KEY (guild_id, id),
  UNIQUE (guild_id, keyword_fold)
);
CREATE TRIGGER IF NOT EXISTS rule_insert AFTER INSERT ON rules BEGIN
  UPDATE rule_sets SET version = lower(hex(randomblob(16))) WHERE guild_id = NEW.guild_id;
END;
CREATE TRIGGER IF NOT EXISTS rule_update AFTER UPDATE ON rules BEGIN
  UPDATE rule_sets SET version = lower(hex(randomblob(16))) WHERE guild_id = NEW.guild_id;
END;
CREATE TRIGGER IF NOT EXISTS rule_delete AFTER DELETE ON rules BEGIN
  UPDATE rule_sets SET version = lower(hex(randomblob(16))) WHERE guild_id = OLD.guild_id;
END;
CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS login_attempts (
  address TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
