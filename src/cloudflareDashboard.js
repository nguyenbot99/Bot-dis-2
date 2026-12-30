import { validateGuildSettings } from './guildSettings.js';
import { resolvePushEndpoint } from './nowPlayingHub.js';

// Botkeep chỉ cần DISCORD_TOKEN: khóa băm một chiều từ token khớp với khóa Worker tự tính từ BOT_TOKEN.
// Vẫn nhận NOW_PLAYING_PUSH_SECRET riêng khi không truyền token.
export function resolveCloudflareDashboard(env = process.env, botToken = '') {
 const { pushUrl, pushSecret } = resolvePushEndpoint(botToken ? { ...env, NOW_PLAYING_PUSH_SECRET: '' } : env, botToken);
 const secret = String(pushSecret ?? '').trim();
 try {
  const base = new URL(pushUrl);
  if (base.protocol !== 'https:' || !/^\/api\/now-playing\/?$/.test(base.pathname) || base.username || base.password || base.search || base.hash || secret.length < 24) return null;
  return { base: base.origin, secret };
 } catch { return null; }
}
// ID bot nằm ở phần đầu token; dùng làm "người sửa" khi chuyển cài đặt cũ sang D1.
export function botIdFromToken(token) {
 const id = Buffer.from(String(token ?? '').split('.')[0], 'base64').toString('utf8');
 return /^\d{17,22}$/.test(id) ? id : null;
}
// Chỉ 401 mới là lệch token; lỗi mạng tạm thời không được làm bot quay về cài đặt cũ.
export async function cloudflareDashboardRejected({ config, probeId, fetchImpl = fetch }) {
 try {
  const res = await fetchImpl(`${config.base}/api/dashboard/bot/settings/${probeId}`, {
   headers: { Authorization: `Bearer ${config.secret}` }, signal: AbortSignal.timeout(6000),
  });
  return res.status === 401;
 } catch { return false; }
}
export function createCloudflareGuildSettingsStore({ config, fetchImpl = fetch, legacy = null, systemActor = null } = {}) {
 const cache = new Map();
 const validId = id => /^\d{17,22}$/.test(String(id));
 async function call(gid, init = {}) {
  const res = await fetchImpl(`${config.base}/api/dashboard/bot/settings/${gid}`, {
   ...init, headers: { Authorization: `Bearer ${config.secret}`, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`Cài đặt Cloudflare chưa sẵn sàng (${res.status}).`);
  return res.json();
 }
 const patchInit = (patch, actor) => ({ method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ patch, actor }) });
 async function get(gid) {
  if (!validId(gid)) throw new Error('ID server không hợp lệ.');
  const hit = cache.get(gid);
  if (hit && Date.now() - hit.at < 3000) return { ...hit.value, previewChannels: [...hit.value.previewChannels] };
  // Hết TTL mà Worker lỗi thì báo lỗi (auto-preview fail-closed), tuyệt đối không áp dụng
  // danh sách kênh cũ vì quản trị viên có thể đã tắt kênh đó trên dashboard.
  let { settings: value, configured } = await call(gid);
  // Lần đầu dùng D1: mang theo danh sách kênh preview đang lưu trên bot, tránh tự nhiên mất cài đặt.
  const old = configured === false && systemActor ? (legacy?.list(gid) ?? []) : [];
  if (old.length) value = (await call(gid, patchInit({ previewChannels: old.slice(0, 30) }, systemActor))).settings;
  if (!Array.isArray(value?.previewChannels) || !Number.isInteger(value?.defaultVolume)) throw new Error('Cài đặt không hợp lệ.');
  cache.set(gid, { at: Date.now(), value });
  return { ...value, previewChannels: [...value.previewChannels] };
 }
 async function update(gid, patch, actor) {
  if (!validId(gid) || !validId(actor)) throw new Error('ID server hoặc người sửa không hợp lệ.');
  const valid = validateGuildSettings(patch);
  const value = (await call(gid, patchInit(valid, actor))).settings;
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
 if (!res.ok) {
  const error = new Error('Cloudflare dashboard chưa nhận trạng thái.');
  error.status = Number(res.status);
  throw error;
 }
}

// Chỉ ghi mã HTTP hoặc mô tả cố định; tuyệt đối không đưa URL, response body hay secret vào log Botkeep.
export function dashboardPushFailureLabel(error) {
 const code = error?.status;
 if (code === 401) return 'Worker từ chối xác thực bot (HTTP 401); kiểm tra phiên bản bot và cặp token trên Botkeep/Worker.';
 if (code === 404) return 'Worker chưa có API đồng bộ dashboard (HTTP 404); kiểm tra phiên bản deploy Worker.';
 if (code === 503) return 'Worker chưa sẵn sàng nhận dashboard (HTTP 503); kiểm tra D1/cấu hình runtime.';
 if (Number.isInteger(code) && code >= 400 && code <= 599) return `Worker trả HTTP ${code}.`;
 return 'Không kết nối được Worker; sẽ tự thử lại.';
}
