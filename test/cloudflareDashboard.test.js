import test from 'node:test';
import assert from 'node:assert/strict';
import { canManage, dashboardSetupMissing, handleDashboard, openSession, sealSession, validateSettings } from '../cloudflare-worker/dashboard.js';
import { botIdFromToken, cloudflareDashboardRejected, dashboardPushFailureLabel, resolveCloudflareDashboard, createCloudflareGuildSettingsStore, cloudflareMusicSnapshot, pushCloudflareDashboardSnapshot } from '../src/cloudflareDashboard.js';

const gid = '223456789012345678', uid = '323456789012345678';
const secret = 'test-secret-long-enough-for-workers-123456789';
const config = { base: 'https://music.example', secret };
const req = (path, init = {}) => new Request('https://music.example' + path, init);

test('Cloudflare OAuth session mã hóa, có hạn và không chấp nhận bị sửa', async () => {
 const token = await sealSession({ id: uid, token: 'oauth-test', csrf: 'csrf', exp: Date.now() + 30000 }, secret);
 assert.equal((await openSession(token, secret))?.id, uid);
 assert.equal(await openSession(token, secret + 'x'), null);
 assert.equal(await openSession(token.slice(0, -2) + '!!', secret), null);
 assert.equal(await openSession(token, secret, Date.now() + 31000), null);
});

test('setting và phân quyền theo server; worker không áp CORS công khai cho API dashboard', async () => {
 assert.equal(canManage(uid, { id: gid, permissions: '32' }), true);
 assert.equal(canManage(uid, { id: gid, permissions: '8' }), true);
 assert.equal(canManage(uid, { id: gid, permissions: '0' }), false);
 assert.equal(canManage('1243061570247069696', { id: gid, permissions: '0' }), true);
 assert.equal(canManage(uid, { id: 'not-id', permissions: '32' }), false);
 assert.deepEqual(validateSettings({ previewChannels: [gid], defaultVolume: 125 }), { previewChannels: [gid], defaultVolume: 125 });
 for (const patch of [{ secret: 1 }, { defaultVolume: 201 }, { previewChannels: [gid, gid] }, {}]) assert.throws(() => validateSettings(patch));
 const env = { DASHBOARD_DB: {}, CLIENT_ID: gid, CLIENT_SECRET: 'test-client-secret', SESSION_SECRET: secret, BOT_TOKEN: secret, NOW_PLAYING_PUSH_SECRET: secret };
 const unauth = await handleDashboard(req(`/api/dashboard/bot/settings/${gid}`), env);
 assert.equal(unauth.status, 401);
 assert.equal(unauth.headers.get('access-control-allow-origin'), null);
 const noCookie = await handleDashboard(req('/dashboard/api/me'), env);
 assert.equal(noCookie.status, 401);
 const incomplete = { ...env, DASHBOARD_DB: undefined, BOT_TOKEN: 'sensitive-but-short' };
 assert.deepEqual(dashboardSetupMissing(incomplete), ['DASHBOARD_DB', 'BOT_TOKEN']);
 const login = await handleDashboard(req('/dashboard/login'), incomplete);
 assert.equal(login.status, 302);
 assert.equal(login.headers.get('location'), '/dashboard?setup=1');
 const status = await handleDashboard(req('/dashboard/api/setup-status'), incomplete);
 const statusText = await status.text();
 assert.equal(status.status, 200);
 assert.deepEqual(JSON.parse(statusText), { ready: false, missing: ['DASHBOARD_DB', 'BOT_TOKEN'] });
 assert.equal(statusText.includes('sensitive-but-short'), false);
 assert.equal(status.headers.get('access-control-allow-origin'), null);
 assert.deepEqual(await (await handleDashboard(req('/dashboard/api/setup-status'), env)).json(), { ready: true });
 const api = await handleDashboard(req('/dashboard/api/me'), incomplete);
 assert.equal(api.status, 503);
 assert.equal(api.headers.get('access-control-allow-origin'), null);
});

test('Worker lọc guild theo OAuth + heartbeat, chặn truy cập chéo và CSRF', async () => {
 const wrong = '423456789012345678';
 const env = { CLIENT_ID: gid, CLIENT_SECRET: 'secret-only-for-test', SESSION_SECRET: secret, BOT_TOKEN: secret, NOW_PLAYING_PUSH_SECRET: secret,
  DASHBOARD_DB: { prepare(sql) { return { bind() { return this; }, async first() {
   if (sql.includes('bot_status')) return { guilds: JSON.stringify([gid]), updated_at: Date.now(), uptime_sec: 50, command_count: 51 };
   if (sql.includes('guild_music')) return null;
   if (sql.includes('guild_settings')) return null;
   throw Error('Unexpected SQL');
  }, async all() { return { results: [] }; } }; } } };
 const original = globalThis.fetch;
 globalThis.fetch = async url => {
  if (String(url).endsWith('/users/@me/guilds')) return Response.json([{ id: gid, permissions: '32', name: 'Test', icon: 'def456icon' }, { id: wrong, permissions: '32', name: 'Other' }]);
  if (String(url).endsWith('/guilds/' + gid)) return Response.json({ id: gid });
  if (String(url).endsWith('/guilds/' + gid + '/channels')) return Response.json([]);
  throw Error('Network request not mocked');
 };
 try {
  const sid = await sealSession({ id: uid, token: 'oauth-test', csrf: 'csrf-token', exp: Date.now() + 60000 }, secret);
  const headers = { Cookie: `dash_sid=${sid}` };
  const me = await handleDashboard(req('/dashboard/api/me', { headers }), env);
  assert.equal(me.status, 200);
  const meBody = await me.json();
  assert.deepEqual(meBody.guilds.map(g => g.id), [gid]);
  assert.equal(meBody.guilds[0].icon, 'def456icon');
  assert.equal((await handleDashboard(req(`/dashboard/api/guilds/${wrong}/settings`, { headers }), env)).status, 403);
  assert.equal((await handleDashboard(req(`/dashboard/api/guilds/${gid}/settings`, { headers }), env)).status, 200);
  const rejected = await handleDashboard(req(`/dashboard/api/guilds/${gid}/settings`, { method: 'PATCH', headers: { ...headers, Origin: 'https://evil.example', 'X-CSRF-Token': 'csrf-token' }, body: '{}' }), env);
  assert.equal(rejected.status, 403);
 } finally { globalThis.fetch = original; }
});

test('Botkeep dùng cùng Worker rõ ràng; get cache ngắn, PATCH không báo thành công giả khi mất kết nối', async () => {
 assert.deepEqual(resolveCloudflareDashboard({ NOW_PLAYING_PUSH_URL: 'https://music.example/api/now-playing', NOW_PLAYING_PUSH_SECRET: secret }), config);
 assert.equal(resolveCloudflareDashboard({ NOW_PLAYING_PUSH_URL: 'https://music.example/api/now-playing', NOW_PLAYING_PUSH_SECRET: 'short' }), null);
 assert.equal(resolveCloudflareDashboard({ NOW_PLAYING_PUSH_URL: 'http://music.example/api/now-playing', NOW_PLAYING_PUSH_SECRET: secret }), null);
 let calls = 0, fail = false;
 const store = createCloudflareGuildSettingsStore({ config, fetchImpl: async (url, init) => {
  assert.equal(url, `https://music.example/api/dashboard/bot/settings/${gid}`);
  assert.equal(init.headers.Authorization, `Bearer ${secret}`);
  calls++;
  if (fail) return { ok: false, status: 503 };
  return { ok: true, json: async () => ({ settings: { previewChannels: [gid], defaultVolume: 120 } }) };
 } });
 assert.equal((await store.get(gid)).defaultVolume, 120);
 assert.equal((await store.get(gid)).defaultVolume, 120);
 assert.equal(calls, 1);
 fail = true;
 await assert.rejects(store.update(gid, { defaultVolume: 130 }, uid), /503/);
 assert.equal((await store.get(gid)).defaultVolume, 120);
});

test('snapshot nhạc riêng guild không phát tán URL/tệp riêng, gửi một chiều có xác thực', async () => {
 const p = { guildId: gid, userdata: { voiceChannelId: uid }, volume: 80, queue: { currentTrack: { title: 'Song', url: 'https://private.example/?secret=foo', source: 'file' } }, upcomingTracks: [] };
 assert.deepEqual(cloudflareMusicSnapshot(p).track, { title: 'Song', author: '', source: 'file' });
 await pushCloudflareDashboardSnapshot({ config, client: { guilds: { cache: new Map([[gid, {}]]) } }, manager: { getAll: () => [p] }, commandCount: 51, fetchImpl: async (url, init) => {
  assert.equal(url, 'https://music.example/api/dashboard/bot/snapshot');
  assert.equal(init.headers.Authorization, `Bearer ${secret}`);
  assert.equal(init.body.includes('private.example'), false);
  assert.equal(JSON.parse(init.body).music[0].guildId, gid);
  return { ok: true };
 } });
});

test('lỗi gửi dashboard có mã HTTP an toàn, không lộ phản hồi, URL hoặc secret vào log', async () => {
 const privateText = 'https://private.example/?token=secret-should-not-appear';
 for (const code of [401, 404, 503, 429]) {
  await assert.rejects(
   pushCloudflareDashboardSnapshot({ config, client: { guilds: { cache: new Map() } }, manager: { getAll: () => [] }, commandCount: 0,
    fetchImpl: async () => ({ ok: false, status: code, text: async () => privateText }) }),
   error => {
    assert.equal(error.status, code);
    assert.equal(dashboardPushFailureLabel(error).includes(privateText), false);
    assert.match(dashboardPushFailureLabel(error), new RegExp(String(code)));
    return true;
   },
  );
 }
 assert.equal(dashboardPushFailureLabel(new Error(privateText)).includes(privateText), false);
});

test('Botkeep chỉ có DISCORD_TOKEN vẫn xác thực được với Worker; token khác bị 401', async () => {
 const token = `${Buffer.from(gid).toString('base64')}.fake.token-for-test-only-1234567890`;
 assert.equal(botIdFromToken(token), gid);
 assert.equal(botIdFromToken('khong-phai-token'), null);
 const db = { prepare: () => ({ bind() { return this; }, async first() { return null; } }) };
 const env = { DASHBOARD_DB: db, BOT_TOKEN: ` ${token}\n` };
 const fetchImpl = (url, init) => handleDashboard(new Request(url, init), env);
 for (const extra of [{}, { NOW_PLAYING_PUSH_SECRET: 'short' }]) {
  const config = resolveCloudflareDashboard(extra, token);
  assert.equal(await cloudflareDashboardRejected({ config, probeId: gid, fetchImpl }), false);
  assert.equal((await fetchImpl(`${config.base}/api/dashboard/bot/settings/${gid}`, { headers: { Authorization: `Bearer ${config.secret}` } })).status, 200);
 }
 const other = resolveCloudflareDashboard({}, token + 'x');
 assert.equal(await cloudflareDashboardRejected({ config: other, probeId: gid, fetchImpl }), true);
 assert.equal(await cloudflareDashboardRejected({ config: other, probeId: gid, fetchImpl: async () => { throw Error('mạng'); } }), false);
 assert.equal(resolveCloudflareDashboard({ NOW_PLAYING_PUSH_URL: 'off' }, token), null);
});

test('Worker trả 401 thì bot không lấy danh sách preview cũ trên đĩa để tự bật lại', async () => {
 let legacyReads = 0;
 const store = createCloudflareGuildSettingsStore({ config,
  fetchImpl: async () => ({ ok: false, status: 401 }),
  legacy: { list: () => { legacyReads++; return [gid]; } }, systemActor: uid });
 await assert.rejects(store.get(gid), /401/);
 await assert.rejects(store.update(gid, { previewChannels: [] }, uid), /401/);
 assert.equal(legacyReads, 0);
});

test('chuyển kênh preview cũ sang D1 đúng một lần, không phục hồi kênh quản trị đã xóa', async () => {
 let row = null, patches = 0;
 const fetchImpl = async (_url, init) => {
  if (init.method === 'PATCH') { patches++; const b = JSON.parse(init.body); assert.equal(b.actor, uid); row = { defaultVolume: 100, ...row, ...b.patch }; }
  return Response.json({ settings: row ?? { previewChannels: [], defaultVolume: 100 }, configured: Boolean(row) });
 };
 const make = () => createCloudflareGuildSettingsStore({ config, fetchImpl, legacy: { list: () => [gid] }, systemActor: uid });
 assert.deepEqual((await make().get(gid)).previewChannels, [gid]); assert.equal(patches, 1);
 row = { previewChannels: [], defaultVolume: 100 };
 assert.deepEqual((await make().get(gid)).previewChannels, []); assert.equal(patches, 1);
});
