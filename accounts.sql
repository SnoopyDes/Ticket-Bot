CREATE TABLE IF NOT EXISTS dashboard_accounts (
  id TEXT PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE NOT NULL,
  salt TEXT NOT NULL, password_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL, last_login INTEGER
);
CREATE TABLE IF NOT EXISTS dashboard_sessions (
  token_hash TEXT PRIMARY KEY, expires INTEGER NOT NULL,
  account_id TEXT REFERENCES dashboard_accounts(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS session_account ON dashboard_sessions(account_id);
CREATE TABLE IF NOT EXISTS audit_context (id INTEGER PRIMARY KEY CHECK(id=1), actor TEXT NOT NULL, actor_id TEXT);
CREATE TABLE IF NOT EXISTS dashboard_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER DEFAULT (unixepoch()*1000),
  actor TEXT NOT NULL, actor_id TEXT, action TEXT NOT NULL, guild_id TEXT, target TEXT,
  before_json TEXT, after_json TEXT
);
CREATE TRIGGER IF NOT EXISTS audit_rules_INSERT AFTER INSERT ON rules
BEGIN
  INSERT INTO dashboard_audit(actor,actor_id,action,guild_id,target,before_json,after_json)
  SELECT actor,actor_id,'Tambah Keyword',NEW.guild_id,NEW.id,
    NULL,
    json_object('keyword',NEW.keyword, 'response',NEW.response, 'match_type',NEW.match_type, 'active',NEW.active)
  FROM audit_context WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS audit_rules_UPDATE AFTER UPDATE ON rules
BEGIN
  INSERT INTO dashboard_audit(actor,actor_id,action,guild_id,target,before_json,after_json)
  SELECT actor,actor_id,'Edit Keyword',NEW.guild_id,NEW.id,
    json_object('keyword',OLD.keyword, 'response',OLD.response, 'match_type',OLD.match_type, 'active',OLD.active),
    json_object('keyword',NEW.keyword, 'response',NEW.response, 'match_type',NEW.match_type, 'active',NEW.active)
  FROM audit_context WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS audit_rules_DELETE AFTER DELETE ON rules
BEGIN
  INSERT INTO dashboard_audit(actor,actor_id,action,guild_id,target,before_json,after_json)
  SELECT actor,actor_id,'Hapus Keyword',OLD.guild_id,OLD.id,
    json_object('keyword',OLD.keyword, 'response',OLD.response, 'match_type',OLD.match_type, 'active',OLD.active),
    NULL
  FROM audit_context WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS audit_dashboard_accounts_INSERT AFTER INSERT ON dashboard_accounts
BEGIN
  INSERT INTO dashboard_audit(actor,actor_id,action,guild_id,target,before_json,after_json)
  SELECT actor,actor_id,'Tambah Admin',NULL,NEW.id,
    NULL,
    json_object('username',NEW.username, 'active',NEW.active)
  FROM audit_context WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS audit_dashboard_accounts_UPDATE AFTER UPDATE OF username,active,password_hash ON dashboard_accounts
BEGIN
  INSERT INTO dashboard_audit(actor,actor_id,action,guild_id,target,before_json,after_json)
  SELECT actor,actor_id,'Edit Admin',NULL,NEW.id,
    json_object('username',OLD.username, 'active',OLD.active),
    json_object('username',NEW.username, 'active',NEW.active)
  FROM audit_context WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS audit_dashboard_accounts_DELETE AFTER DELETE ON dashboard_accounts
BEGIN
  INSERT INTO dashboard_audit(actor,actor_id,action,guild_id,target,before_json,after_json)
  SELECT actor,actor_id,'Hapus Admin',NULL,OLD.id,
    json_object('username',OLD.username, 'active',OLD.active),
    NULL
  FROM audit_context WHERE id=1;
END;


CREATE TRIGGER IF NOT EXISTS revoke_admin_sessions AFTER UPDATE OF username,active,password_hash ON dashboard_accounts
BEGIN
  DELETE FROM dashboard_sessions WHERE account_id=NEW.id;
END;
