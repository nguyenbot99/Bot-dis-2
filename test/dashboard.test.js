import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { mountDashboard, dashboardCanManage, sealDashboardSession, openDashboardSession } from '../src/dashboard.js';
import { validateGuildSettings, GUILD_SETTING_FIELDS, createGuildSettingsStore } from '../src/guildSettings.js';
import { buildHealthPayload } from '../src/health.js';
import { buildGlobalRegistry } from '../src/globalRegistry.js';
import { commands, dmCommands } from '../src/commands.js';
import { createNativeYouTubePlugin } from '../src/youtubeNative.js';
import { describeYouTubeFailure, makeYouTubeSourceError } from '../src/sourceErrorPolicy.js';
import { resolveSingleYouTubeMeta, resolveYouTubeCollection } from '../src/policy.js';

const owner = '123456789012345678', guildId = '223456789012345678', otherId = '323456789012345678', clientId = '423456789012345678';
const secret = 'not-a-real-secret-for-unit-tests-only-1234567890';

test('phiên mã hóa AES-GCM có thời hạn; sai khóa/tamper/đã hết hạn không mở được', () => {
 const now = Date.now(); const token = sealDashboardSession({ id: owner, token: 'oauth-test', csrf: 'csrf', exp: now + 60_000 }, secret);
 assert.equal(openDashboardSession(token, secret, now)?.id, owner);
 assert.equal(openDashboardSession(token, secret + 'z', now), null);
 assert.equal(openDashboardSession(token.slice(0, -1) + '!', secret, now), null);
 assert.equal(openDashboardSession(token, secret, now + 61_000), null);
});

test('quyền Manage Guild/Admin/owner bắt buộc bot cũng ở trong guild', () => {
 const ids = new Set([guildId]);
 assert.equal(dashboardCanManage(owner, { id: guildId, permissions: '32' }, ids, () => false), true);
 assert.equal(dashboardCanManage(owner, { id: guildId, permissions: '8' }, ids, () => false), true);
 assert.equal(dashboardCanManage(owner, { id: guildId, permissions: '0' }, ids, () => false), false);
 assert.equal(dashboardCanManage(owner, { id: otherId, permissions: '32' }, ids, () => true), false);
 assert.equal(dashboardCanManage(owner, { id: guildId, permissions: '0' }, ids, () => true), true);
});

test('setting schema chỉ có trường bot thực sự đọc; từ chối field lạ và volume sai', () => {
 assert.deepEqual(GUILD_SETTING_FIELDS.map(f => f.key), ['previewChannels', 'defaultVolume']);
 assert.deepEqual(validateGuildSettings({ defaultVolume: 120, previewChannels: [guildId] }), { defaultVolume: 120, previewChannels: [guildId] });
 for (const patch of [{ fakeToggle: true }, { defaultVolume: 201 }, { defaultVolume: '80' }, { previewChannels: [guildId, guildId] }, {}]) assert.throws(() => validateGuildSettings(patch));
});

test('PostgreSQL store lưu patch có audit, bot thấy setting mới ngay sau update', async () => {
 let row = null; const logs = [];
 const query = async (sql, values = []) => {
  if (sql.includes('CREATE TABLE')) return { rows: [] };
  if (sql.startsWith('INSERT INTO guild_settings')) { row ||= {}; return { rows: [] }; }
  if (sql.startsWith('SELECT settings')) return { rows: row ? [{ settings: row }] : [] };
  if (sql.startsWith('UPDATE guild_settings')) { row = JSON.parse(values[1]); return { rows: [] }; }
  if (sql.startsWith('INSERT INTO guild_audit_logs')) { logs.push({ guild: values[0], actor: values[1], old: JSON.parse(values[2]), next: JSON.parse(values[3]) }); return { rows: [] }; }
  if (sql.startsWith('SELECT actor_id')) return { rows: logs };
  return { rows: [] };
 };
 const pool = { query, connect: async () => ({ query, release() {} }), end: async () => {} };
 const store = await createGuildSettingsStore({ pool });
 assert.equal((await store.get(guildId)).defaultVolume, 100);
 await store.update(guildId, { previewChannels: [otherId], defaultVolume: 120 }, owner);
 assert.deepEqual((await store.get(guildId)).previewChannels, [otherId]);
 assert.equal((await store.get(guildId)).defaultVolume, 120);
 assert.equal(logs.length, 1); assert.equal(logs[0].actor, owner);
 assert.equal(logs[0].old.defaultVolume, 100);
 await store.close();
});

test('health đúng trường hợp ready/not-ready và global registry giữ /gif /announce DM', () => {
 const fake = { isReady: () => false, guilds: { cache: new Map([[guildId, {}]]) } };
 assert.deepEqual(buildHealthPayload(fake, 55.9), { ok: false, discordReady: false, uptimeSec: 55, guilds: 1 });
 fake.isReady = () => true; assert.equal(buildHealthPayload(fake).ok, true);
 const global = buildGlobalRegistry(commands, dmCommands);
 assert.equal(global.length, commands.length);
 assert.deepEqual(global.find(c => c.name === 'announce').contexts, [0, 1]);
 assert.ok(global.find(c => c.name === 'announce').options.some(o => o.name === 'ping_users'));
 assert.deepEqual(global.find(c => c.name === 'previewconfig').contexts, [0]);
 assert.equal(global.find(c => c.name === 'previewconfig').default_member_permissions, '32');
});

test('YouTube HTTP 403/429: một lượt thử, không cookie/PoToken và báo lỗi thân thiện', async () => {
 for (const code of [403, 429]) {
  let calls = 0;
  const plugin = createNativeYouTubePlugin({ fetchImpl: async (url, init) => {
   calls++; assert.match(String(url), /youtubei\/v1\/player/);
   assert.equal(init.headers.Cookie, undefined);
   assert.equal(init.headers.Authorization, undefined);
   assert.equal(JSON.stringify(init.body).includes('poToken'), false);
   return { ok: false, status: code };
  } });
  await assert.rejects(plugin.getStream({ id: '7h9ST6bd-5w', url: 'https://youtu.be/7h9ST6bd-5w' }), new RegExp(`Video YouTube.*HTTP ${code}`));
  assert.equal(calls, 1);
  assert.equal(makeYouTubeSourceError(code).isPolicyBlock, true);
  assert.match(describeYouTubeFailure(makeYouTubeSourceError(code), { source: 'youtube' }), new RegExp(`HTTP ${code}`));
 }
 assert.equal(describeYouTubeFailure(makeYouTubeSourceError(403), { source: 'soundcloud' }), null);
});

test('metadata YouTube 403/429 không hỏi endpoint dự phòng sau khi bị từ chối', async () => {
 for (const code of [403, 429]) {
  let count = 0;
  const reject = async () => { count++; return { status: code, ok: false }; };
  await assert.rejects(resolveSingleYouTubeMeta('7h9ST6bd-5w', reject), new RegExp(`HTTP ${code}`));
  assert.equal(count, 1);
  count = 0;
  await assert.rejects(resolveYouTubeCollection({ playlistId: 'PLabcdef1234567', fetchImpl: reject }), new RegExp(`HTTP ${code}`));
  assert.equal(count, 1);
 }
});

test('OAuth, phân quyền từng API, CSRF, guild isolation, nhạc và registry lấy từ bot thật', async () => {
 let writes = 0;
 const settings = { available: true, get: async () => ({ previewChannels: [], defaultVolume: 100 }), audit: async () => [], update: async (_gid, patch) => { writes++; return patch; } };
 const fakeClient = { guilds: { cache: new Map([[guildId, { channels: { cache: new Map([[otherId, { id: otherId, name: 'music', type: 0 }]]) } }]]) }, isReady: () => true, application: { id: clientId } };
 const app = express(); app.use('/dashboard/api', express.json());
 const enabled = mountDashboard(app, { client: fakeClient, manager: { get: () => ({ queue: { currentTrack: { title: 'Bài nhạc', source: 'youtube' } }, upcomingTracks: [], userdata: { voiceChannelId: otherId } }) }, commands, settings,
  env: { CLIENT_ID: clientId, CLIENT_SECRET: 'fake-secret-only', SESSION_SECRET: secret, DASHBOARD_URL: 'https://dashboard.example' },
  fetchImpl: async url => {
   if (String(url).endsWith('/oauth2/token')) return new Response(JSON.stringify({ access_token: 'test-token', scope: 'identify guilds', expires_in: 3600 }), { status: 200 });
   if (String(url).endsWith('/users/@me/guilds')) return new Response(JSON.stringify([{ id: guildId, name: 'Allowed', icon: 'abc123icon', permissions: '32' }, { id: otherId, name: 'Forbidden', permissions: '32' }]));
   if (String(url).endsWith('/users/@me')) return new Response(JSON.stringify({ id: owner }));
   throw new Error('Unexpected request');
  } });
 assert.equal(enabled.enabled, true);
 const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
 const base = `http://127.0.0.1:${server.address().port}`;
 try {
  const login = await fetch(`${base}/dashboard/login`, { redirect: 'manual' });
  assert.equal(login.status, 302);
  const stateCookie = login.headers.get('set-cookie').split(';')[0];
  const state = new URL(login.headers.get('location')).searchParams.get('state');
  assert.equal(new URL(login.headers.get('location')).searchParams.get('redirect_uri'), 'https://dashboard.example/dashboard/callback');
  const forged = await fetch(`${base}/dashboard/callback?code=fake&state=wrong`, { headers: { cookie: stateCookie }, redirect: 'manual' });
  assert.equal(forged.status, 400);
  const callback = await fetch(`${base}/dashboard/callback?code=fake&state=${state}`, { headers: { cookie: stateCookie }, redirect: 'manual' });
  assert.equal(callback.status, 303);
  const sid = callback.headers.get('set-cookie').split(';')[0];
  assert.match(callback.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Lax/);
  const headers = { cookie: sid };
  const me = await (await fetch(`${base}/dashboard/api/me`, { headers })).json();
  assert.deepEqual(me.guilds.map(g => g.id), [guildId]);
  assert.equal(me.guilds[0].icon, 'abc123icon');
  const denied = await fetch(`${base}/dashboard/api/guilds/${otherId}/settings`, { headers }); assert.equal(denied.status, 403);
  const deniedWrite = await fetch(`${base}/dashboard/api/guilds/${otherId}/settings`, { method: 'PATCH', headers: { ...headers, origin: 'https://dashboard.example', 'x-csrf-token': me.csrf, 'content-type': 'application/json' }, body: '{}' });
  assert.equal(deniedWrite.status, 403); assert.equal(writes, 0);
  const noCsrf = await fetch(`${base}/dashboard/api/guilds/${guildId}/settings`, { method: 'PATCH', headers: { ...headers, origin: 'https://dashboard.example', 'content-type': 'application/json' }, body: '{}' });
  assert.equal(noCsrf.status, 403); assert.equal(writes, 0);
  const good = await fetch(`${base}/dashboard/api/guilds/${guildId}/settings`, { method: 'PATCH', headers: { ...headers, origin: 'https://dashboard.example', 'x-csrf-token': me.csrf, 'content-type': 'application/json' }, body: JSON.stringify({ defaultVolume: 140, previewChannels: [otherId] }) });
  assert.equal(good.status, 200); assert.equal(writes, 1);
  const music = await (await fetch(`${base}/dashboard/api/guilds/${guildId}/music`, { headers })).json(); assert.equal(music.track.title, 'Bài nhạc');
  const registry = await (await fetch(`${base}/dashboard/api/commands`, { headers })).json(); assert.equal(registry.length, commands.length);
  const unauthenticated = await fetch(`${base}/dashboard/api/guilds/${guildId}/music`); assert.equal(unauthenticated.status, 401);
 } finally { await new Promise(resolve => server.close(resolve)); }
});
