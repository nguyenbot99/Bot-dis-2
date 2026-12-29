-- PostgreSQL (Neon/Render). Chạy tự động lúc bot khởi động khi DATABASE_URL có giá trị.
CREATE TABLE IF NOT EXISTS guild_settings (
 guild_id TEXT PRIMARY KEY CHECK (guild_id ~ '^[0-9]{17,22}$'),
 settings JSONB NOT NULL DEFAULT '{}'::jsonb,
 updated_by TEXT NOT NULL,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS guild_audit_logs (
 id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 guild_id TEXT NOT NULL,
 actor_id TEXT NOT NULL,
 old_settings JSONB NOT NULL,
 new_settings JSONB NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS guild_audit_logs_guild_date ON guild_audit_logs (guild_id, created_at DESC);
