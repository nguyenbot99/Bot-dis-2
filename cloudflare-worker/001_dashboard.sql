-- D1: chạy bằng wrangler d1 execute <DATABASE_NAME> --remote --file cloudflare-worker/001_dashboard.sql
CREATE TABLE IF NOT EXISTS guild_settings (guild_id TEXT PRIMARY KEY, settings TEXT NOT NULL, updated_by TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS guild_audit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, actor_id TEXT NOT NULL, old_settings TEXT NOT NULL, new_settings TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS guild_audit_guild_id ON guild_audit_logs(guild_id, id DESC);
CREATE TABLE IF NOT EXISTS bot_status (id INTEGER PRIMARY KEY CHECK (id=1), guilds TEXT NOT NULL, updated_at INTEGER NOT NULL, uptime_sec INTEGER NOT NULL DEFAULT 0, command_count INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS guild_music (guild_id TEXT PRIMARY KEY, snapshot TEXT NOT NULL, updated_at INTEGER NOT NULL);
