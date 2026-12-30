// Dashboard trên cùng origin Cloudflare Worker với Now Playing; không sử dụng API nhạc công khai để quản trị.
const API = 'https://discord.com/api/v10';
const RAW = 'https://raw.githubusercontent.com/nguyenbot99/Bot-dis-2/refs/heads/main/dashboard/';
const ID = /^\d{17,22}$/;
// Chỉ công bố tên mục chưa đạt; không trả giá trị/độ dài secret, token hoặc ID.
export function dashboardSetupMissing(env = {}) {
 const missing = [];
 if (!env.DASHBOARD_DB) missing.push('DASHBOARD_DB');
 if (!ID.test(env.CLIENT_ID || '')) missing.push('CLIENT_ID');
 if (String(env.CLIENT_SECRET || '').length < 8) missing.push('CLIENT_SECRET');
 if (String(env.SESSION_SECRET || '').length < 32) missing.push('SESSION_SECRET');
 if (String(env.BOT_TOKEN || '').length < 30) missing.push('BOT_TOKEN');
 return missing;
}
const defaults = { previewChannels: [], defaultVolume: 100 };
const fields = [
 { key: 'previewChannels', label: 'Kênh tự sửa embed', type: 'channels', description: 'Chỉ tự sửa link tại kênh được chọn; cần bật PREVIEW_AUTO_ENABLED.' },
 { key: 'defaultVolume', label: 'Âm lượng mặc định khi mở phiên mới', type: 'integer', min: 0, max: 200, description: '0–200%; không thay âm lượng phiên đang chạy.' },
];
const enc = new TextEncoder();
const dec = new TextDecoder();
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (status, error) => json({ error }, status);
const bytesTo64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const from64 = str => Uint8Array.from(atob(str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - str.length % 4) % 4)), c => c.charCodeAt(0));
const cookie = (name, value, maxAge) => `${name}=${value}; Path=/dashboard; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
const readCookie = (request, name) => (request.headers.get('cookie') || '').split(';').map(s => s.trim()).find(s => s.startsWith(`${name}=`))?.slice(name.length + 1) || '';
const originOf = request => new URL(request.url).origin;
const keyFor = async secret => crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', enc.encode(`zi-dashboard-v1:${secret}`)), 'AES-GCM', false, ['encrypt', 'decrypt']);
export async function sealSession(payload, secret) {
 const iv = crypto.getRandomValues(new Uint8Array(12));
 const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(secret), enc.encode(JSON.stringify(payload))));
 return bytesTo64(new Uint8Array([...iv, ...cipher]));
}
export async function openSession(value, secret, now = Date.now()) {
 if (!value || value.length > 4096) return null;
 try {
  const raw = from64(value), iv = raw.slice(0, 12);
  const data = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await keyFor(secret), raw.slice(12))));
  return ID.test(data.id) && typeof data.token === 'string' && data.exp > now && typeof data.csrf === 'string' ? data : null;
 } catch { return null; }
}
export function validateSettings(patch) {
 if (!patch || typeof patch !== 'object' || Array.isArray(patch) || !Object.keys(patch).length || Object.keys(patch).some(k => !fields.some(f => f.key === k))) throw Error('Setting không được hỗ trợ.');
 if (Object.hasOwn(patch, 'previewChannels') && (!Array.isArray(patch.previewChannels) || patch.previewChannels.length > 30 || patch.previewChannels.some(x => !ID.test(x)) || new Set(patch.previewChannels).size !== patch.previewChannels.length)) throw Error('Danh sách kênh không hợp lệ.');
 if (Object.hasOwn(patch, 'defaultVolume') && (!Number.isInteger(patch.defaultVolume) || patch.defaultVolume < 0 || patch.defaultVolume > 200)) throw Error('Âm lượng phải từ 0 đến 200%.');
 return patch;
}
export function canManage(user, guild, ownerIds = '') {
 if (!guild || !ID.test(guild.id)) return false;
 if (user === '1243061570247069696' || String(ownerIds).split(/[\s,;]+/).includes(user)) return true;
 try { return Boolean(guild.owner || (BigInt(guild.permissions) & 0x28n)); } catch { return false; }
}
async function discord(path, token, bot = false) {
 const res = await fetch(`${API}${path}`, { headers: { Authorization: `${bot ? 'Bot' : 'Bearer'} ${token}` }, signal: AbortSignal.timeout(7000) });
 if (!res.ok) throw Error(`Discord ${res.status}`);
 return res.json();
}
async function settings(db, gid) {
 const row = await db.prepare('SELECT settings FROM guild_settings WHERE guild_id=?').bind(gid).first();
 return { ...defaults, ...(row ? JSON.parse(row.settings) : {}) };
}
async function update(db, gid, patch, actor) {
 validateSettings(patch);
 const base = JSON.stringify(defaults), delta = JSON.stringify(patch), now = Date.now();
 // D1 batch atomic: đọc before, gộp patch và ghi audit trong CÙNG transaction;
 // không đọc before ở request riêng vì hai quản trị viên có thể sửa đồng thời.
 await db.batch([
  db.prepare('INSERT INTO guild_settings (guild_id, settings, updated_by, updated_at) VALUES (?,?,?,?) ON CONFLICT(guild_id) DO NOTHING').bind(gid, base, actor, now),
  db.prepare('INSERT INTO guild_audit_logs (guild_id, actor_id, old_settings, new_settings, created_at) SELECT guild_id, ?, json_patch(?, settings), json_patch(json_patch(?, settings), ?), ? FROM guild_settings WHERE guild_id=?').bind(actor, base, base, delta, now, gid),
  db.prepare('UPDATE guild_settings SET settings=json_patch(json_patch(?, settings), ?), updated_by=?, updated_at=? WHERE guild_id=?').bind(base, delta, actor, now, gid),
  db.prepare('DELETE FROM guild_audit_logs WHERE guild_id=? AND id NOT IN (SELECT id FROM guild_audit_logs WHERE guild_id=? ORDER BY id DESC LIMIT 200)').bind(gid, gid),
 ]);
 return settings(db, gid);
}
async function payload(request, max = 8192) {
 const text = await request.text();
 if (text.length > max) throw Error('Dữ liệu quá dài.');
 return JSON.parse(text);
}
// Cùng công thức với resolvePushEndpoint() của bot: hai bên có chung Bot Token nên tự có chung khóa,
// Botkeep không phải khai báo thêm biến nào ngoài DISCORD_TOKEN.
export async function deriveBotSecret(botToken) {
 const key = await crypto.subtle.importKey('raw', enc.encode('bot-dis-2-push-v1'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
 const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(botToken)));
 return [...mac].map(b => b.toString(16).padStart(2, '0')).join('');
}
function sameBearer(actual, expected) {
 const a = enc.encode(actual), b = enc.encode(`Bearer ${expected}`);
 if (a.length !== b.length) return false;
 let diff = 0; for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
 return diff === 0;
}
async function botAuthorized(request, env) {
 const actual = request.headers.get('authorization') || '';
 const token = String(env.BOT_TOKEN || '').trim(), explicit = String(env.NOW_PLAYING_PUSH_SECRET || '').trim();
 if (token.length >= 30 && sameBearer(actual, await deriveBotSecret(token))) return true;
 return explicit.length >= 24 && sameBearer(actual, explicit);
}
const limits = new Map();
function limited(request, key, max) {
 const addr = request.headers.get('CF-Connecting-IP') || 'unknown', now = Date.now();
 const k = `${addr}:${key}`, old = limits.get(k), next = old && old.until > now ? old : { n: 0, until: now + 60000 };
 if (limits.size > 1500) limits.clear(); next.n++; limits.set(k, next);
 return next.n > max;
}
async function identity(request, env) {
 const session = await openSession(readCookie(request, 'dash_sid'), env.SESSION_SECRET);
 if (!session) return null;
 const guilds = await discord('/users/@me/guilds', session.token);
 return { ...session, guilds: Array.isArray(guilds) ? guilds : [] };
}
function security(response) {
 const h = new Headers(response.headers);
 h.set('Cache-Control', 'no-store'); h.set('X-Content-Type-Options', 'nosniff');
 h.set('Content-Security-Policy', "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' https://cdn.discordapp.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
 return new Response(response.body, { status: response.status, headers: h });
}
const assetCache = new Map();
async function asset(name, type) {
 const hit = assetCache.get(name);
 if (hit && Date.now() - hit.at < 300000) return new Response(hit.text, { headers: { 'Content-Type': type } });
 const res = await fetch(RAW + name, { cf: { cacheTtl: 300 } });
 if (!res.ok) return fail(503, 'Không tải được giao diện dashboard.');
 const text = await res.text(); assetCache.set(name, { text, at: Date.now() });
 return new Response(text, { headers: { 'Content-Type': type } });
}
export async function handleDashboard(request, env) {
 const url = new URL(request.url), path = url.pathname, method = request.method;
 if (!path.startsWith('/dashboard') && !path.startsWith('/api/dashboard/bot/')) return null;
 try {
  const db = env.DASHBOARD_DB;
  // API riêng cho bot; không nhận từ trình duyệt, không dùng ghép với endpoint public của Now Playing.
  if (path.startsWith('/api/dashboard/bot/')) {
   if (!db || !await botAuthorized(request, env)) return fail(401, 'Bot chưa được xác thực.');
   const match = path.match(/^\/api\/dashboard\/bot\/settings\/(\d{17,22})$/);
   if (match && method === 'GET') {
    const row = await db.prepare('SELECT 1 AS found FROM guild_settings WHERE guild_id=?').bind(match[1]).first();
    return json({ settings: await settings(db, match[1]), configured: Boolean(row) });
   }
   if (match && method === 'PATCH') {
    const body = await payload(request);
    if (!ID.test(body.actor)) return fail(400, 'Người sửa không hợp lệ.');
    return json({ settings: await update(db, match[1], body.patch, body.actor) });
   }
   if (path === '/api/dashboard/bot/snapshot' && method === 'POST') {
    const body = await payload(request, 200000);
    if (!Array.isArray(body.guilds) || body.guilds.length > 1000 || body.guilds.some(g => !ID.test(g))) return fail(400, 'Danh sách server không hợp lệ.');
    const unique = [...new Set(body.guilds)], time = Date.now();
    const music = Array.isArray(body.music) ? body.music.slice(0, 200) : [];
    if (music.some(item => !unique.includes(item?.guildId))) return fail(400, 'Server nhạc không hợp lệ.');
    await db.batch([
     db.prepare('INSERT INTO bot_status (id, guilds, updated_at, uptime_sec, command_count) VALUES (1,?,?,?,?) ON CONFLICT(id) DO UPDATE SET guilds=excluded.guilds, updated_at=excluded.updated_at, uptime_sec=excluded.uptime_sec, command_count=excluded.command_count').bind(JSON.stringify(unique), time, Number(body.uptimeSec) || 0, Number(body.commandCount) || 0),
     ...music.map(item => db.prepare('INSERT INTO guild_music (guild_id, snapshot, updated_at) VALUES (?,?,?) ON CONFLICT(guild_id) DO UPDATE SET snapshot=excluded.snapshot, updated_at=excluded.updated_at').bind(item.guildId, JSON.stringify({ voiceChannelId: item.voiceChannelId ?? null, paused: Boolean(item.paused), volume: item.volume ?? null, track: item.track ?? null, queue: Array.isArray(item.queue) ? item.queue.slice(0, 30) : [] }), time)),
    ]);
    return json({ ok: true });
   }
   return fail(404, 'Không tìm thấy API bot.');
  }
  const missing = dashboardSetupMissing(env), enabled = missing.length === 0;
  if (path === '/dashboard/api/setup-status' && method === 'GET') {
   return security(json(enabled ? { ready: true } : { ready: false, missing }));
  }
  if (path === '/dashboard' || path === '/dashboard/') return security(await asset('index.html', 'text/html; charset=utf-8'));
  if (path === '/dashboard/style.css') return security(await asset('style.css', 'text/css; charset=utf-8'));
  if (path === '/dashboard/app.js') return security(await asset('app.js', 'text/javascript; charset=utf-8'));
  if (!enabled) {
   // Điều hướng người mở trang về giao diện hướng dẫn thay vì in JSON kỹ thuật
   // trong trình duyệt. API vẫn trả 503 để không giả vờ OAuth đã sẵn sàng.
   if (path === '/dashboard/login' && method === 'GET') {
    return security(new Response(null, { status: 302, headers: { Location: '/dashboard?setup=1' } }));
   }
   return security(fail(503, 'Dashboard chưa cấu hình Cloudflare D1/OAuth/secret.'));
  }
  const redirect = `${originOf(request)}/dashboard/callback`;
  if (path === '/dashboard/login' && method === 'GET') {
   if (limited(request, 'login', 10)) return security(fail(429, 'Thử lại sau một phút.'));
   const state = bytesTo64(crypto.getRandomValues(new Uint8Array(24)));
   const target = new URL('https://discord.com/oauth2/authorize');
   target.search = new URLSearchParams({ client_id: env.CLIENT_ID, response_type: 'code', redirect_uri: redirect, scope: 'identify guilds', state }).toString();
   return security(new Response(null, { status: 302, headers: { Location: target.toString(), 'Set-Cookie': cookie('dash_state', state, 300) } }));
  }
  if (path === '/dashboard/callback' && method === 'GET') {
   if (limited(request, 'callback', 10)) return security(fail(429, 'Thử lại sau một phút.'));
   const state = readCookie(request, 'dash_state'), code = url.searchParams.get('code');
   if (!state || !/^[A-Za-z0-9_-]{32}$/.test(state) || state !== url.searchParams.get('state') || !code || code.length > 500) return security(fail(400, 'Phiên OAuth không hợp lệ.'));
   const form = new URLSearchParams({ client_id: env.CLIENT_ID, client_secret: env.CLIENT_SECRET, grant_type: 'authorization_code', code, redirect_uri: redirect });
   const oauth = await fetch(`${API}/oauth2/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form, signal: AbortSignal.timeout(8000) });
   if (!oauth.ok) return security(fail(502, 'Đăng nhập Discord thất bại.'));
   const token = await oauth.json();
   if (!token.access_token || !String(token.scope).split(' ').includes('guilds')) return security(fail(502, 'Thiếu quyền OAuth.'));
   const user = await discord('/users/@me', token.access_token);
   if (!ID.test(user?.id)) return security(fail(502, 'Không xác thực được người dùng.'));
   const exp = Date.now() + Math.min(3540, Math.max(60, Number(token.expires_in || 3600) - 60)) * 1000;
   const sealed = await sealSession({ id: user.id, token: token.access_token, csrf: bytesTo64(crypto.getRandomValues(new Uint8Array(24))), exp }, env.SESSION_SECRET);
   const headers = new Headers({ Location: '/dashboard' });
   headers.append('Set-Cookie', cookie('dash_state', '', 0)); headers.append('Set-Cookie', cookie('dash_sid', sealed, Math.floor((exp - Date.now()) / 1000)));
   return security(new Response(null, { status: 303, headers }));
  }
  if (!path.startsWith('/dashboard/api/')) return security(fail(404, 'Không tìm thấy trang.'));
  let auth;
  try { auth = await identity(request, env); } catch { return security(fail(401, 'Không xác minh được quyền Discord; hãy đăng nhập lại.')); }
  if (!auth) return security(fail(401, 'Phiên đăng nhập đã hết hạn.'));
  const csrf = () => request.headers.get('origin') === originOf(request) && request.headers.get('x-csrf-token') === auth.csrf;
  if (path === '/dashboard/api/logout' && method === 'POST') {
   if (!csrf()) return security(fail(403, 'CSRF không hợp lệ.'));
   return security(new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json', 'Set-Cookie': cookie('dash_sid', '', 0) } }));
  }
  const status = await db.prepare('SELECT guilds, updated_at, uptime_sec, command_count FROM bot_status WHERE id=1').first();
  const live = status && Date.now() - status.updated_at < 45000;
  const present = live ? new Set(JSON.parse(status.guilds)) : new Set();
  const managed = auth.guilds.filter(g => present.has(g.id) && canManage(auth.id, g, env.OWNER_IDS));
  if (path === '/dashboard/api/me' && method === 'GET') return security(json({ id: auth.id, csrf: auth.csrf, guilds: managed.map(g => ({ id: g.id, name: g.name, icon: g.icon })) }));
  if (path === '/dashboard/api/overview' && method === 'GET') {
   const perms = '915172444204112'; // Cùng tập quyền tối thiểu theo tính năng ở dashboard Express.
   const inviteUrl = `https://discord.com/oauth2/authorize?${new URLSearchParams({ client_id: env.CLIENT_ID, scope: 'bot applications.commands', permissions: perms })}`;
   return security(json({ online: Boolean(live), uptimeSec: live ? Number(status.uptime_sec) + Math.floor((Date.now() - status.updated_at) / 1000) : 0, guilds: present.size, managedGuilds: managed.length, commandCount: live ? status.command_count : 0, inviteUrl, supportUrl: /^https:\/\//.test(env.SUPPORT_URL || '') ? env.SUPPORT_URL : null }));
  }
  if (path === '/dashboard/api/commands' && method === 'GET') {
   const selected = url.searchParams.get('guildId');
   const global = await discord(`/applications/${env.CLIENT_ID}/commands`, env.BOT_TOKEN, true);
   let guildCommands = [];
   if (selected) {
    if (!managed.some(g => g.id === selected)) return security(fail(403, 'Không có quyền với server này.'));
    const found = await discord(`/guilds/${selected}`, env.BOT_TOKEN, true);
    if (found.id !== selected) return security(fail(403, 'Bot không có trong server.'));
    guildCommands = await discord(`/applications/${env.CLIENT_ID}/guilds/${selected}/commands`, env.BOT_TOKEN, true);
   }
   const cmds = new Map([...global, ...guildCommands].map(c => [`${c.type}:${c.name}`, c]));
   return security(json([...cmds.values()].map(c => ({ name: c.name, type: c.type, description: c.description || 'Menu ngữ cảnh', options: c.options || [] }))));
  }
  const guildMatch = path.match(/^\/dashboard\/api\/guilds\/(\d{17,22})\/(settings|music)$/);
  if (!guildMatch) return security(fail(404, 'Không tìm thấy API.'));
  const [, gid, section] = guildMatch;
  if (!managed.some(g => g.id === gid)) return security(fail(403, 'Bạn hoặc bot không có quyền với server này.'));
  // Kiểm tra bot vẫn ở server ngay tại request, không chỉ dựa vào heartbeat lưu trong D1.
  let botGuild;
  try { botGuild = await discord(`/guilds/${gid}`, env.BOT_TOKEN, true); }
  catch { return security(fail(403, 'Bot không còn trong server hoặc Discord tạm không xác minh được.')); }
  if (botGuild.id !== gid) return security(fail(403, 'Bot không có trong server.'));
  if (section === 'music' && method === 'GET') {
   const row = await db.prepare('SELECT snapshot, updated_at FROM guild_music WHERE guild_id=?').bind(gid).first();
   const empty = { voiceChannelId: null, paused: false, volume: null, track: null, queue: [] };
   return security(json(row && Date.now() - row.updated_at < 45000 ? JSON.parse(row.snapshot) : empty));
  }
  if (section !== 'settings') return security(fail(405, 'Phương thức không được hỗ trợ.'));
  if (method === 'GET') {
   const channels = await discord(`/guilds/${gid}/channels`, env.BOT_TOKEN, true);
   const audit = await db.prepare('SELECT actor_id, old_settings, new_settings, created_at FROM guild_audit_logs WHERE guild_id=? ORDER BY id DESC LIMIT 12').bind(gid).all();
   return security(json({ settings: await settings(db, gid), fields, channels: channels.filter(c => c.type === 0).map(c => ({ id: c.id, name: c.name })), audit: audit.results.map(a => ({ ...a, old_settings: JSON.parse(a.old_settings), new_settings: JSON.parse(a.new_settings), created_at: new Date(a.created_at).toISOString() })) }));
  }
  if (method === 'PATCH') {
   if (limited(request, `write:${auth.id}`, 20)) return security(fail(429, 'Thử lại sau một phút.'));
   if (!csrf()) return security(fail(403, 'CSRF không hợp lệ.'));
   const patch = validateSettings(await payload(request));
   if (patch.previewChannels) {
    const channels = await discord(`/guilds/${gid}/channels`, env.BOT_TOKEN, true);
    if (patch.previewChannels.some(id => !channels.some(c => c.id === id && c.type === 0))) return security(fail(400, 'Kênh không thuộc server.'));
   }
   return security(json({ settings: await update(db, gid, patch, auth.id) }));
  }
  return security(fail(405, 'Phương thức không được hỗ trợ.'));
 } catch (e) {
  if (/^(Setting|Danh sách|Âm lượng|Dữ liệu quá dài)/.test(e?.message || '')) return security(fail(400, e.message));
  return security(fail(503, 'Dashboard tạm không sẵn sàng; thử lại sau.'));
 }
}
