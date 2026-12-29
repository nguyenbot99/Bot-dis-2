import { readFileSync } from 'node:fs';
import { createPreviewChannelStore } from './previewAuto.js';

export const DEFAULT_GUILD_SETTINGS = Object.freeze({ previewChannels: [], defaultVolume: 100 });
export const GUILD_SETTING_FIELDS = Object.freeze([
 { key: 'previewChannels', label: 'Kênh tự sửa embed', type: 'channels', description: 'Bot chỉ tự sửa link tại các kênh chữ được chọn; cần bật PREVIEW_AUTO_ENABLED.' },
 { key: 'defaultVolume', label: 'Âm lượng mặc định khi mở phiên mới', type: 'integer', min: 0, max: 200, description: 'Mức 0–200%; không thay đổi âm lượng của bài đang phát.' },
]);
const validId = id => /^\d{17,22}$/.test(String(id));
export function validateGuildSettings(raw) {
 if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(k => !GUILD_SETTING_FIELDS.some(f => f.key === k))) throw new Error('Setting không được hỗ trợ.');
 const out = {};
 if (Object.hasOwn(raw, 'previewChannels')) {
  if (!Array.isArray(raw.previewChannels) || raw.previewChannels.length > 30 || raw.previewChannels.some(id => !validId(id)) || new Set(raw.previewChannels).size !== raw.previewChannels.length) throw new Error('Danh sách kênh không hợp lệ (tối đa 30 kênh).');
  out.previewChannels = [...raw.previewChannels];
 }
 if (Object.hasOwn(raw, 'defaultVolume')) {
  if (!Number.isInteger(raw.defaultVolume) || raw.defaultVolume < 0 || raw.defaultVolume > 200) throw new Error('Âm lượng mặc định phải từ 0 đến 200%.');
  out.defaultVolume = raw.defaultVolume;
 }
 if (!Object.keys(out).length) throw new Error('Chưa chọn setting cần lưu.');
 return out;
}

// Không có DATABASE_URL: giữ chế độ Botkeep cũ; Render/Dashboard phải dùng DB thật.
export async function createGuildSettingsStore({ databaseUrl = process.env.DATABASE_URL, legacy = createPreviewChannelStore(), pool: injectedPool = null } = {}) {
 let pool = injectedPool;
 if (!pool && databaseUrl) {
  const { Pool } = await import('pg');
  pool = new Pool({ connectionString: databaseUrl, max: 2, connectionTimeoutMillis: 4000, idleTimeoutMillis: 10000 });
 }
 if (pool) {
  try { await pool.query(readFileSync(new URL('../db/001_dashboard.sql', import.meta.url), 'utf8')); }
  catch (e) { await pool.end?.(); throw new Error(`Không thể khởi tạo database dashboard (${e?.code ?? 'DB_ERROR'}).`); }
 }
 const cache = new Map();
 async function get(guildId) {
  if (!validId(guildId)) throw new Error('ID server không hợp lệ.');
  if (!pool) return { ...DEFAULT_GUILD_SETTINGS, previewChannels: legacy.list(guildId) };
  const hit = cache.get(guildId);
  if (hit && Date.now() - hit.at < 3000) return { ...hit.value, previewChannels: [...hit.value.previewChannels] };
  const { rows } = await pool.query('SELECT settings FROM guild_settings WHERE guild_id = $1', [guildId]);
  const settings = rows[0]?.settings ?? {};
  const value = { ...DEFAULT_GUILD_SETTINGS, ...settings };
  cache.set(guildId, { value, at: Date.now() });
  return { ...value, previewChannels: [...value.previewChannels] };
 }
 async function update(guildId, patch, actorId) {
  if (!pool) {
   const valid = validateGuildSettings(patch);
   if (Object.hasOwn(valid, 'defaultVolume')) throw new Error('Cần DATABASE_URL để lưu âm lượng mặc định.');
   for (const id of legacy.list(guildId)) if (!valid.previewChannels.includes(id)) legacy.update(guildId, id, false);
   for (const id of valid.previewChannels) if (!legacy.enabled(guildId, id)) legacy.update(guildId, id, true);
   return get(guildId);
  }
  if (!validId(guildId) || !validId(actorId)) throw new Error('ID server hoặc người sửa không hợp lệ.');
  const valid = validateGuildSettings(patch);
  const cx = await pool.connect();
  try {
   await cx.query('BEGIN');
   // Khóa từng guild, kể cả lần ghi đầu tiên, tránh mất bản cập nhật đồng thời.
   await cx.query('INSERT INTO guild_settings (guild_id, settings, updated_by) VALUES ($1, $2::jsonb, $3) ON CONFLICT (guild_id) DO NOTHING', [guildId, '{}', actorId]);
   const { rows } = await cx.query('SELECT settings FROM guild_settings WHERE guild_id = $1 FOR UPDATE', [guildId]);
   const before = { ...DEFAULT_GUILD_SETTINGS, ...rows[0].settings };
   const after = { ...before, ...valid };
   await cx.query('UPDATE guild_settings SET settings=$2::jsonb, updated_by=$3, updated_at=now() WHERE guild_id=$1', [guildId, JSON.stringify(after), actorId]);
   await cx.query('INSERT INTO guild_audit_logs (guild_id, actor_id, old_settings, new_settings) VALUES ($1,$2,$3::jsonb,$4::jsonb)', [guildId, actorId, JSON.stringify(before), JSON.stringify(after)]);
   await cx.query('DELETE FROM guild_audit_logs WHERE guild_id=$1 AND id NOT IN (SELECT id FROM guild_audit_logs WHERE guild_id=$1 ORDER BY created_at DESC LIMIT 200)', [guildId]);
   await cx.query('COMMIT');
   cache.delete(guildId);
   return after;
  } catch (e) { await cx.query('ROLLBACK'); throw e; }
  finally { cx.release(); }
 }
 async function audit(guildId) {
  if (!pool) return [];
  const { rows } = await pool.query('SELECT actor_id, old_settings, new_settings, created_at FROM guild_audit_logs WHERE guild_id=$1 ORDER BY created_at DESC LIMIT 12', [guildId]);
  return rows;
 }
 return { get, update, audit, available: Boolean(pool), close: () => pool?.end?.() };
}
