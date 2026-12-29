import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { isBotOwner } from './access.js';
import { GUILD_SETTING_FIELDS } from './guildSettings.js';

const discordApi = 'https://discord.com/api/v10';
const validId = id => /^\d{17,22}$/.test(String(id));
const minute = 60_000;
const escapeCookie = raw => String(raw || '').replace(/[^A-Za-z0-9_-]/g, '');
const safeEq = (a, b) => {
 const aa = Buffer.from(String(a)); const bb = Buffer.from(String(b));
 return aa.length === bb.length && timingSafeEqual(aa, bb);
};
export function sealDashboardSession(payload, secret) {
 if (String(secret).length < 32) throw new Error('SESSION_SECRET phải dài ít nhất 32 ký tự.');
 const key = createHash('sha256').update(`dashboard-v1:${secret}`).digest();
 const iv = randomBytes(12);
 const cipher = createCipheriv('aes-256-gcm', key, iv);
 const data = Buffer.concat([cipher.update(JSON.stringify(payload)), cipher.final()]);
 return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url');
}
export function openDashboardSession(token, secret, now = Date.now()) {
 if (!token || token.length > 4096 || String(secret).length < 32) return null;
 try {
  const buf = Buffer.from(token, 'base64url');
  if (buf.length < 30) return null;
  const key = createHash('sha256').update(`dashboard-v1:${secret}`).digest();
  const decipher = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  const data = JSON.parse(Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString());
  return validId(data.id) && typeof data.token === 'string' && data.exp > now && typeof data.csrf === 'string' ? data : null;
 } catch { return null; }
}
export function dashboardCanManage(userId, guild, botGuildIds, ownerFn = isBotOwner) {
 if (!guild || !validId(guild.id) || !botGuildIds.has(guild.id)) return false;
 if (ownerFn(userId)) return true;
 try { return Boolean(guild.owner || (BigInt(guild.permissions) & 0x28n)); } catch { return false; }
}

export function mountDashboard(app, { client, manager, commands, settings, env = process.env, fetchImpl = fetch } = {}) {
 const baseUrl = String(env.DASHBOARD_URL ?? '').replace(/\/$/, '');
 const enabled = settings.available && /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(baseUrl)
  && validId(env.CLIENT_ID) && String(env.CLIENT_SECRET ?? '').length >= 8 && String(env.SESSION_SECRET ?? '').length >= 32;
 const redirectUri = `${baseUrl}/dashboard/callback`;
 const buckets = new Map();
 function limited(req, res, key, max) {
  const addr = req.socket.remoteAddress ?? 'unknown'; // Không tin X-Forwarded-For của khách.
  const label = `${addr}:${key}`, now = Date.now();
  const b = buckets.get(label);
  const next = b && b.until > now ? b : { n: 0, until: now + minute };
  next.n++;
  if (buckets.size > 1000) buckets.clear();
  buckets.set(label, next);
  if (next.n > max) { res.status(429).json({ error: 'Thử lại sau một phút.' }); return true; }
  return false;
 }
 const cookie = (name, value, age) => `${name}=${value}; Path=/dashboard; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
 const cookies = req => Object.fromEntries(String(req.headers.cookie ?? '').split(';').map(x => x.trim().split('=').slice(0, 2)).filter(x => x.length === 2));
 async function discordGet(path, token) {
  const r = await fetchImpl(`${discordApi}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`DISCORD_${r.status}`);
  return r.json();
 }
 async function identity(req, res) {
  const data = openDashboardSession(escapeCookie(cookies(req).dash_sid), env.SESSION_SECRET);
  if (!data) { res.status(401).json({ error: 'Phiên đăng nhập đã hết hạn.' }); return null; }
  try {
   // Luôn kiểm tra quyền guild mới nhất từ Discord tại MỖI API request.
   const guilds = await discordGet('/users/@me/guilds', data.token);
   if (!Array.isArray(guilds)) throw new Error('BAD_GUILDS');
   return { ...data, guilds: guilds.filter(g => dashboardCanManage(data.id, g, new Set(client.guilds.cache.keys()))) };
  } catch { res.status(401).json({ error: 'Không xác minh được quyền Discord; hãy đăng nhập lại.' }); return null; }
 }
 async function withGuild(req, res) {
  const auth = await identity(req, res);
  if (!auth) return null;
  const guildId = req.params.guildId;
  if (!validId(guildId) || !auth.guilds.some(g => g.id === guildId)) { res.status(403).json({ error: 'Không có quyền với server này.' }); return null; }
  return auth;
 }
 app.use('/dashboard', (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Content-Security-Policy', "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' https://cdn.discordapp.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
  next();
 });
 app.get('/dashboard', (_req, res) => {
  res.type('html').send(readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8'));
 });
 app.get('/dashboard/style.css', (_req, res) => res.type('css').send(readFileSync(new URL('../dashboard/style.css', import.meta.url), 'utf8')));
 app.get('/dashboard/app.js', (_req, res) => res.type('js').send(readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8')));
 app.get('/dashboard/login', (req, res) => {
  if (!enabled) return res.status(503).json({ error: 'Dashboard chưa cấu hình DATABASE_URL / OAuth / SESSION_SECRET.' });
  if (limited(req, res, 'login', 8)) return;
  const state = randomBytes(24).toString('base64url');
  res.set('Set-Cookie', cookie('dash_state', state, 300));
  const u = new URL('https://discord.com/oauth2/authorize');
  u.search = new URLSearchParams({ client_id: env.CLIENT_ID, response_type: 'code', redirect_uri: redirectUri, scope: 'identify guilds', state }).toString();
  res.redirect(302, u.toString());
 });
 app.get('/dashboard/callback', async (req, res) => {
  if (!enabled) return res.status(503).send('Dashboard chưa cấu hình.');
  if (limited(req, res, 'callback', 10)) return;
  const state = escapeCookie(cookies(req).dash_state);
  res.set('Set-Cookie', cookie('dash_state', '', 0));
  if (!state || !safeEq(state, req.query.state) || typeof req.query.code !== 'string' || req.query.code.length > 500) return res.status(400).send('Phiên OAuth không hợp lệ.');
  try {
   const body = new URLSearchParams({ client_id: env.CLIENT_ID, client_secret: env.CLIENT_SECRET, grant_type: 'authorization_code', code: req.query.code, redirect_uri: redirectUri });
   const r = await fetchImpl(`${discordApi}/oauth2/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, signal: AbortSignal.timeout(8000) });
   if (!r.ok) throw new Error('OAUTH_FAILED');
   const token = await r.json();
   if (!token.access_token || !String(token.scope).includes('guilds')) throw new Error('OAUTH_SCOPE');
   const user = await discordGet('/users/@me', token.access_token);
   if (!validId(user.id)) throw new Error('BAD_USER');
   const exp = Date.now() + Math.min(3600, Math.max(60, Number(token.expires_in) - 60)) * 1000;
   const sealed = sealDashboardSession({ id: user.id, token: token.access_token, csrf: randomBytes(24).toString('base64url'), exp }, env.SESSION_SECRET);
   res.set('Set-Cookie', cookie('dash_sid', sealed, Math.floor((exp - Date.now()) / 1000)));
   res.redirect(303, '/dashboard');
  } catch { res.status(502).send('Discord OAuth thất bại; vui lòng thử đăng nhập lại.'); }
 });
 app.post('/dashboard/api/logout', async (req, res) => {
  const auth = await identity(req, res);
  if (!auth) return;
  if (req.get('origin') !== baseUrl || !safeEq(req.get('x-csrf-token'), auth.csrf)) return res.status(403).json({ error: 'CSRF không hợp lệ.' });
  res.set('Set-Cookie', cookie('dash_sid', '', 0));
  res.json({ ok: true });
 });
 app.get('/dashboard/api/me', async (req, res) => {
  if (!enabled) return res.status(503).json({ error: 'Dashboard chưa cấu hình. Xem README.' });
  const auth = await identity(req, res); if (!auth) return;
  res.json({ id: auth.id, csrf: auth.csrf, guilds: auth.guilds.map(g => ({ id: g.id, name: g.name, icon: g.icon })) });
 });
 app.get('/dashboard/api/overview', async (req, res) => {
  const auth = await identity(req, res); if (!auth) return;
  const perms = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory', 'AddReactions', 'AttachFiles', 'Connect', 'Speak', 'ManageWebhooks', 'ManageMessages', 'ManageChannels', 'ManageRoles', 'MuteMembers', 'SendMessagesInThreads', 'SendPolls', 'SendVoiceMessages', 'SetVoiceChannelStatus', 'CreatePublicThreads', 'CreatePrivateThreads'].reduce((sum, p) => sum | (PermissionFlagsBits[p] ?? 0n), 0n);
  const clientId = client.application?.id || env.CLIENT_ID;
  res.json({ online: client.isReady(), uptimeSec: Math.floor(process.uptime()), guilds: client.guilds.cache.size, commandCount: commands.length,
   inviteUrl: `https://discord.com/oauth2/authorize?${new URLSearchParams({ client_id: clientId, scope: 'bot applications.commands', permissions: perms.toString() })}`,
   supportUrl: /^https:\/\//.test(env.SUPPORT_URL ?? '') ? env.SUPPORT_URL : null,
   managedGuilds: auth.guilds.length });
 });
 app.get('/dashboard/api/commands', async (req, res) => {
  if (!await identity(req, res)) return;
  res.json(commands.map(c => ({ name: c.name, type: c.type, description: c.description ?? 'Menu ngữ cảnh', options: c.options ?? [] })));
 });
 app.get('/dashboard/api/guilds/:guildId/settings', async (req, res) => {
  if (!await withGuild(req, res)) return;
  try {
   const guild = client.guilds.cache.get(req.params.guildId);
   const channels = [...guild.channels.cache.values()].filter(c => c.type === ChannelType.GuildText).map(c => ({ id: c.id, name: c.name }));
   res.json({ settings: await settings.get(req.params.guildId), fields: GUILD_SETTING_FIELDS, channels, audit: await settings.audit(req.params.guildId) });
  } catch { res.status(503).json({ error: 'Database chưa sẵn sàng.' }); }
 });
 app.patch('/dashboard/api/guilds/:guildId/settings', async (req, res) => {
  const auth = await withGuild(req, res); if (!auth) return;
  if (limited(req, res, `write:${auth.id}`, 20)) return;
  if (req.get('origin') !== baseUrl || !safeEq(req.get('x-csrf-token'), auth.csrf)) return res.status(403).json({ error: 'CSRF không hợp lệ.' });
  try {
   const patch = req.body;
   if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Dữ liệu không hợp lệ.');
   if (patch.previewChannels) {
    const guild = client.guilds.cache.get(req.params.guildId);
    if (!Array.isArray(patch.previewChannels) || patch.previewChannels.some(id => guild.channels.cache.get(id)?.type !== ChannelType.GuildText)) throw new Error('Kênh không thuộc server hoặc không phải kênh chữ.');
   }
   res.json({ settings: await settings.update(req.params.guildId, patch, auth.id) });
  } catch (e) {
   const safe = /^(Setting|Danh sách|Âm lượng|Chưa chọn|Kênh|Dữ liệu|ID server)/.test(String(e?.message ?? ''));
   res.status(safe ? 400 : 503).json({ error: safe ? e.message : 'Không lưu được database.' });
  }
 });
 app.get('/dashboard/api/guilds/:guildId/music', async (req, res) => {
  if (!await withGuild(req, res)) return;
  const p = manager.get(req.params.guildId);
  const asTrack = t => t ? { title: String(t.title ?? 'Không rõ').slice(0, 120), author: String(t.metadata?.author ?? '').slice(0, 80), source: String(t.source ?? '').slice(0, 40), url: /^https:\/\//.test(t.url ?? '') ? t.url : null } : null;
  res.json({ voiceChannelId: p?.userdata?.voiceChannelId ?? null, paused: Boolean(p?.isPaused), volume: p?.volume ?? null,
   track: asTrack(p?.queue?.currentTrack), queue: (p?.upcomingTracks ?? []).slice(0, 30).map(asTrack) });
 });
 return { enabled, redirectUri };
}
