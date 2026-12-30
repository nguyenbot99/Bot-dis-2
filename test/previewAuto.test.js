import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { getFixedPreviewUrl, planAutoPreview, createPreviewChannelStore, relayFixedPreview } from '../src/previewAuto.js';
import { resolveSocialPreview, buildSocialPreviewPayload } from '../src/socialPreview.js';
import { commands } from '../src/commands.js';

const guildId = '123456789012345678';
const channelId = '223456789012345678';
const messageFor = content => ({ guildId, channelId, content, author: { username: 'Guest', displayAvatarURL: () => 'https://example.org/avatar.png' }, attachments: { size: 0 } });

test('lệnh previewconfig chỉ hiện cho Manage Guild và có action/channel đúng kiểu', () => {
 const c = commands.find(command => command.name === 'previewconfig');
 assert.equal(c.default_member_permissions, '32');
 assert.equal(c.dm_permission, false);
 assert.deepEqual(c.options[0].choices.map(choice => choice.value), ['add', 'remove', 'list']);
 assert.equal(c.options[1].type, 7);
 assert.deepEqual(c.options[1].channel_types, [0]);
});

test('fixer chỉ đổi link bài đăng hợp lệ, bỏ tracker và không cho URL giả mạo/SSRF', () => {
 const pairs = [
  ['https://x.com/a/status/123456?utm=x', 'https://fxtwitter.com/a/status/123456'],
  ['https://vt.tiktok.com/ZS123abc/?utm=x', 'https://tnktok.com/ZS123abc/'],
  ['https://www.tiktok.com/@demo/video/7325911295549558048?is_copy_url=1', 'https://tnktok.com/@demo/video/7325911295549558048'],
  ['https://vm.tiktok.com/ZMabc123/', 'https://tnktok.com/ZMabc123/'],
  ['https://www.instagram.com/reel/ABCd_9/?igsh=x', 'https://www.ddinstagram.com/reel/ABCd_9/'],
  ['https://www.facebook.com/watch/?v=123&secret=x', 'https://www.facecot.com/watch/?v=123'],
  ['https://www.reddit.com/r/a/comments/12abc/title/?utm=x', 'https://www.rxddit.com/r/a/comments/12abc/title/'],
  ['https://bsky.app/profile/a.bsky.social/post/123abc', 'https://fxbsky.app/profile/a.bsky.social/post/123abc'],
  ['https://threads.net/@somebody/post/ABC12', 'https://fixthreads.seria.moe/@somebody/post/ABC12'],
  ['https://pinterest.com/pin/12345/', 'https://pinterestez.com/pin/12345/'],
  ['https://pixiv.net/en/artworks/12345', 'https://phixiv.net/en/artworks/12345'],
  ['https://www.tumblr.com/a/123456/hello', 'https://fxtumblr.com/a/123456/hello'],
 ];
 for (const [input, expected] of pairs) assert.equal(getFixedPreviewUrl(input), expected);
 for (const input of [
  'http://x.com/a/status/123456', 'https://x.com.evil.org/a/status/123456',
  'https://x.com@127.0.0.1/a/status/123456', 'https://x.com:8080/a/status/123456',
  'https://www.youtube.com/watch?v=123', 'https://x.com/a', 'https://bsky.app/profile/a',
 ]) assert.equal(getFixedPreviewUrl(input), null);
});

test('tự sửa chỉ tin người gửi một link, không đụng webhook/bot, file, spoiler, multi-link', () => {
 const msg = messageFor('Xem này https://x.com/a/status/123456?tracking=1!');
 assert.deepEqual(planAutoPreview(msg), { content: 'Xem này https://fxtwitter.com/a/status/123456!', fixed: 'https://fxtwitter.com/a/status/123456' });
 for (const variant of [
  { author: { bot: true } }, { webhookId: 'a' }, { attachments: { size: 1 } },
  { content: 'https://x.com/a/status/123456 https://x.com/b/status/123456' },
  { content: '||https://x.com/a/status/123456||' }, { content: '<https://x.com/a/status/123456>' },
  { content: '`https://x.com/a/status/123456`' }, { reference: { messageId: 'a' } },
 ]) assert.equal(planAutoPreview({ ...msg, ...variant }), null);
});

test('kênh tự sửa mặc định tắt, lưu trên ổ đĩa và không bật server khác', async () => {
 const dir = await mkdtemp(path.join(tmpdir(), 'preview-test-'));
 try {
  const opts = { primaryFile: path.join(dir, 'one.json'), backupFile: path.join(dir, 'two.json') };
  const s = createPreviewChannelStore(opts);
  assert.equal(s.enabled(guildId, channelId), false);
  s.update(guildId, channelId, true);
  assert.equal(s.enabled(guildId, channelId), true);
  assert.equal(s.enabled('323456789012345678', channelId), false);
  assert.deepEqual(createPreviewChannelStore(opts).list(guildId), [channelId]);
  s.update(guildId, channelId, false);
  assert.deepEqual(createPreviewChannelStore(opts).list(guildId), []);
 } finally { await rm(dir, { recursive: true, force: true }); }
});

function fakeRelay({ embeds = [{ type: 'video' }], throwOnSend = false, canDelete = true, permissions = true } = {}) {
 let removedOriginal = false; let removedWebhook = false; let sent;
 const hook = {
  owner: { id: 'bot' }, name: 'Bot Preview Fixer',
  send: async payload => { sent = payload; if (throwOnSend) throw Error('fail'); return { id: 'posted' }; },
  deleteMessage: async id => { assert.equal(id, 'posted'); removedWebhook = true; },
 };
 const msg = {
  ...messageFor('https://x.com/a/status/123456'), client: { user: { id: 'bot' } },
  guild: { members: { me: { permissionsIn: () => ({ has: () => permissions }) } } },
  channel: { fetchWebhooks: async () => [hook], messages: { fetch: async () => ({ embeds }) } },
  delete: async () => { if (!canDelete) throw Error('forbidden'); removedOriginal = true; },
 };
 return { msg, state: () => ({ removedOriginal, removedWebhook, sent }) };
}

test('webhook chỉ xóa gốc khi thấy embed thật và đã gửi thành công', async () => {
 const { msg, state } = fakeRelay();
 assert.equal(await relayFixedPreview(msg, planAutoPreview(msg)), 'replaced');
 assert.equal(state().removedOriginal, true);
 assert.equal(state().removedWebhook, false);
 assert.deepEqual(state().sent.allowedMentions, { parse: [] });
});

test('TikTok chỉ thay tin gốc khi embed có ảnh/video, không xóa nếu proxy trả Notice', async () => {
 const message = messageFor('https://vt.tiktok.com/ZS123abc/');
 for (const embeds of [
  [{ type: 'rich', title: 'Notice', description: 'Due to a legal request, this service is no longer available.' }],
  [{ type: 'rich', title: '❌ Video unavailable' }],
 ]) {
  const { msg, state } = fakeRelay({ embeds });
  msg.content = message.content;
  assert.equal(await relayFixedPreview(msg, planAutoPreview(msg), { wait: async () => {} }), 'kept_original');
  assert.equal(state().removedOriginal, false);
  assert.equal(state().removedWebhook, true);
 }
 for (const embeds of [[{ type: 'video' }], [{ type: 'rich', image: { url: 'https://example.org/image.png' } }]]) {
  const { msg, state } = fakeRelay({ embeds });
  msg.content = message.content;
  assert.equal(await relayFixedPreview(msg, planAutoPreview(msg)), 'replaced');
  assert.equal(state().removedOriginal, true);
  assert.match(state().sent.content, /https:\/\/tnktok\.com\/ZS123abc\//);
 }
});

test('thiếu quyền, gửi lỗi, không có embed, hoặc xóa gốc lỗi: giữ tin gốc', async () => {
 const denied = fakeRelay({ permissions: false });
 assert.equal(await relayFixedPreview(denied.msg, planAutoPreview(denied.msg)), 'missing_permissions');
 assert.equal(denied.state().sent, undefined);
 for (const opts of [{ throwOnSend: true }, { embeds: [] }, { canDelete: false }]) {
  const { msg, state } = fakeRelay(opts);
  assert.equal(await relayFixedPreview(msg, planAutoPreview(msg), { wait: async () => {} }), 'kept_original');
  assert.equal(state().removedOriginal, false);
  assert.equal(state().removedWebhook, !opts.throwOnSend);
 }
});

test('/preview nếu thiếu tệp sẽ gửi một link fixer có thể tạo embed, không chèn link trong <>', async () => {
 const result = await resolveSocialPreview('https://www.reddit.com/r/a/comments/12abc/title/?utm=secret');
 const payload = buildSocialPreviewPayload(result, { note: 'Tệp lớn' });
 assert.equal(payload.content, 'https://www.rxddit.com/r/a/comments/12abc/title/');
 assert.deepEqual(payload.embeds, []);
 assert.deepEqual(payload.allowedMentions, { parse: [] });
 const tiktok = await resolveSocialPreview('https://vt.tiktok.com/ZS123abc/?utm=secret', {
  fetchImpl: async () => { throw new Error('Dịch vụ TikWM không phản hồi'); },
 });
 assert.equal(buildSocialPreviewPayload(tiktok).content, 'https://tnktok.com/ZS123abc/');
});
