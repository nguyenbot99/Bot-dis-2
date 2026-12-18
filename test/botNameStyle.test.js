import test from 'node:test';
import assert from 'node:assert/strict';
import { applyBotGuildNameStyle, NAME_STYLE_BODY, NAME_STYLE_GUILD_ID } from '../src/botNameStyle.js';

test('chỉ cập nhật font của bot trong server đã chọn, không cần token hoặc lệnh startup mới', async () => {
 let calls = 0;
 const c = {
  guilds: { cache: new Map([[NAME_STYLE_GUILD_ID, { id: NAME_STYLE_GUILD_ID }]]) },
  rest: { patch: async (route, options) => {
   calls++;
   assert.equal(route, `/guilds/${NAME_STYLE_GUILD_ID}/members/@me`);
   assert.deepEqual(options.body, {
    display_name_font_id: 3,
    display_name_effect_id: 3,
    display_name_colors: [0xB388FF],
   });
   assert.equal(options.body, NAME_STYLE_BODY);
   assert.equal(Object.keys(options).join(), 'body');
   return { display_name_styles: { font_id: 3, effect_id: 3, colors: [0xB388FF] } };
  } },
 };
 assert.deepEqual(await applyBotGuildNameStyle(c), { status: 'confirmed' });
 assert.equal(calls, 1);
});

test('không đụng server khác; Discord nhận 200 nhưng thiếu style thì không báo đã áp dụng', async () => {
 const other = '123456789012345678';
 const c = { guilds: { cache: new Map([[other, {}]]) }, rest: { patch: () => { throw new Error('never'); } } };
 assert.deepEqual(await applyBotGuildNameStyle(c), { status: 'skipped', reason: 'not_in_guild' });
 assert.deepEqual(await applyBotGuildNameStyle(c, 'bad'), { status: 'skipped', reason: 'guild_id_invalid' });
 c.guilds.cache.set(NAME_STYLE_GUILD_ID, {});
 c.rest.patch = async () => ({ nick: 'Bot' });
 assert.deepEqual(await applyBotGuildNameStyle(c), { status: 'accepted_unverified' });
});

test('Discord từ chối style không làm bot crash; chỉ lộ mã lỗi, không lộ nội dung/token', async () => {
 const c = {
  guilds: { cache: new Map([[NAME_STYLE_GUILD_ID, {}]]) },
  rest: { patch: async () => { throw Object.assign(new Error('secret must not log'), { status: 403 }); } },
 };
 assert.deepEqual(await applyBotGuildNameStyle(c), { status: 'failed', code: '403' });
});
