import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ButtonBuilder, ButtonStyle } from 'discord.js';
import { decoratePlayerButton, PLAYER_ICON_NAMES, setPlayerIconIds, syncPlayerIcons } from '../src/playerIcons.js';

test('tất cả icon thật là PNG 128x128, nhỏ hơn giới hạn 256 KiB của Discord', async () => {
 for (const key of Object.keys(PLAYER_ICON_NAMES)) {
  const bytes = await readFile(new URL(`../assets/player-icons/${key}.png`, import.meta.url));
  assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
  assert.equal(bytes.readUInt32BE(16), 128);
  assert.equal(bytes.readUInt32BE(20), 128);
  assert.ok(bytes.byteLength < 256 * 1024, `${key} vượt giới hạn tải emoji`);
 }
});

test('nút dùng emoji ứng dụng thật; khi chưa có thì dùng ký hiệu chữ, không dùng emoji điện thoại', () => {
 try {
  setPlayerIconIds();
  const fallback = decoratePlayerButton(new ButtonBuilder().setCustomId('player_pause').setStyle(ButtonStyle.Primary), 'pause', 'Tạm dừng', '❚❚  Tạm dừng').toJSON();
  assert.equal(fallback.label, '❚❚  Tạm dừng');
  assert.equal(fallback.emoji, undefined);
  setPlayerIconIds({ pause: '123456789012345678' });
  const custom = decoratePlayerButton(new ButtonBuilder().setCustomId('player_pause').setStyle(ButtonStyle.Primary), 'pause', 'Tạm dừng', '❚❚  Tạm dừng').toJSON();
  assert.equal(custom.label, 'Tạm dừng');
  assert.deepEqual(custom.emoji, { id: '123456789012345678', name: 'bd_pause_v2' });
 } finally { setPlayerIconIds(); }
});

test('chỉ tạo emoji còn thiếu, restart không tạo trùng', async () => {
 const keys = Object.keys(PLAYER_ICON_NAMES);
 const items = new Map([[0, { name: PLAYER_ICON_NAMES.prev, id: '123456789012345670' }]]);
 const created = [];
 const application = { emojis: {
  fetch: async () => items,
  create: async ({ name, attachment }) => {
   assert.ok(Buffer.isBuffer(attachment));
   created.push(name);
   const emoji = { name, id: String(123456789012345671n + BigInt(created.length)) };
   items.set(items.size, emoji);
   return emoji;
  },
 } };
 try {
  const first = await syncPlayerIcons(application);
  assert.equal(first.loaded, keys.length);
  assert.equal(first.created, keys.length - 1);
  assert.equal(created.length, keys.length - 1);
  const second = await syncPlayerIcons(application, { readIcon: async () => { throw new Error('không cần đọc ảnh'); } });
  assert.equal(second.loaded, keys.length);
  assert.equal(second.created, 0);
  assert.equal(created.length, keys.length - 1);
 } finally { setPlayerIconIds(); }
});

test('Discord từ chối lấy danh sách emoji: không upload bừa, nút vẫn hoạt động', async () => {
 const app = { emojis: {
  fetch: async () => { throw Object.assign(new Error('network'), { code: 503 }); },
  create: () => { throw new Error('không được upload khi fetch hỏng'); },
 } };
 const result = await syncPlayerIcons(app);
 assert.equal(result.loaded, 0);
 assert.equal(result.created, 0);
 assert.equal(result.failed, '503');
});
