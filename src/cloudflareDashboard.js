import { validateGuildSettings } from './guildSettings.js';

// Botkeep chỉ cần kết nối outbound HTTPS: dùng cùng secret rõ ràng với Worker nhận Now Playing.
export function resolveCloudflareDashboard(env = process.env) {
 const secret = String(env.NOW_PLAYING_PUSH_SECRET ?? '').trim();
 try {
  const base = new URL(env.NOW_PLAYING_PUSH_URL);
  if (base.protocol !== 'https:' || !/^\/api\/now-playing\/?$/.test(base.pathname) || base.username || base.password || base.search || base.hash || secret.length < 24) return null;
  return { base: base.origin, secret };
 } catch { return null; }
}
export function createCloudflareGuildSettingsStore({ config, fetchImpl = fetch } = {}) {
 const cache = new Map();
 const validId = id => /^\d{17,22}$/.test(String(id));
 async function call(gid, init = {}) {
  const res = await fetchImpl(`${config.base}/api/dashboard/bot/settings/${gid}`, {
   ...init, headers: { Authorization: `Bearer ${config.secret}`, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`Cài đặt Cloudflare chưa sẵn sàng (${res.status}).`);
  return (await res.json()).settings;
 }
 async function get(gid) {
  if (!validId(gid)) throw new Error('ID server không hợp lệ.');
  const hit = cache.get(gid);
  if (hit && Date.now() - hit.at < 3000) return { ...hit.value, previewChannels: [...hit.value.previewChannels] };
  // Hết TTL mà Worker lỗi thì báo lỗi (auto-preview fail-closed), tuyệt đối không áp dụng
  // danh sách kênh cũ vì quản trị viên có thể đã tắt kênh đó trên dashboard.
  const value = await call(gid);
  if (!Array.isArray(value?.previewChannels) || !Number.isInteger(value?.defaultVolume)) throw new Error('Cài đặt không hợp lệ.');
  cache.set(gid, { at: Date.now(), value });
  return { ...value, previewChannels: [...value.previewChannels] };
 }
 async function update(gid, patch, actor) {
  if (!validId(gid) || !validId(actor)) throw new Error('ID server hoặc người sửa không hợp lệ.');
  const valid = validateGuildSettings(patch);
  const value = await call(gid, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ patch: valid, actor }) });
  cache.set(gid, { at: Date.now(), value });
  return value;
 }
 return { get, update, audit: async () => [], available: false, close: () => {}, cloudflare: true };
}
export function cloudflareMusicSnapshot(player) {
 const track = t => t ? {
  title: String(t.title ?? 'Không rõ').slice(0, 120),
  author: String(t.metadata?.author ?? '').slice(0, 80),
  source: String(t.source ?? '').slice(0, 40),
 } : null;
 return { guildId: player.guildId, voiceChannelId: player.userdata?.voiceChannelId ?? null,
  paused: Boolean(player.isPaused), volume: player.volume ?? null,
  track: track(player.queue?.currentTrack), queue: (player.upcomingTracks ?? []).slice(0, 30).map(track) };
}
export async function pushCloudflareDashboardSnapshot({ config, client, manager, commandCount, fetchImpl = fetch }) {
 const body = JSON.stringify({ guilds: [...client.guilds.cache.keys()],
  uptimeSec: Math.floor(process.uptime()), commandCount,
  music: manager.getAll().filter(p => p?.guildId && !p.destroyed).map(cloudflareMusicSnapshot) });
 const res = await fetchImpl(`${config.base}/api/dashboard/bot/snapshot`, {
  method: 'POST', headers: { Authorization: `Bearer ${config.secret}`, 'Content-Type': 'application/json' },
  body, signal: AbortSignal.timeout(7000),
 });
 if (!res.ok) throw new Error(`Cloudflare dashboard chưa nhận trạng thái (${res.status}).`);
}
