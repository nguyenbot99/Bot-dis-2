import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('cài đặt server dùng form thật để nút Lưu phát submit và báo xác nhận gần nút', () => {
 const source = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');
 assert.match(source, /const form = el\('form', 'card'\)/);
 assert.match(source, /save\.type = 'submit'/);
 assert.match(source, /form\.addEventListener\('submit'/);
 assert.match(source, /matchesSettings\(confirmed\.settings, patch\)/);
 assert.match(source, /saveStatus\.setAttribute\('aria-live', 'polite'\)/);
});

test('bộ chọn server của dashboard hiện avatar Discord và fallback chữ viết tắt', () => {
 const app = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');
 const html = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8');
 const css = readFileSync(new URL('../dashboard/style.css', import.meta.url), 'utf8');
 assert.match(app, /cdn\.discordapp\.com\/icons\/\$\{guild\.id\}/);
 assert.match(app, /icon\.startsWith\('a_'\) \? 'gif' : 'webp'/);
 assert.match(app, /function createGuildAvatar\(guild\)/);
 assert.match(app, /renderGuildPicker\(\)/);
 assert.match(html, /id="guildPickerButton"/);
 assert.match(html, /id="guildPickerMenu"/);
 assert.match(html, /id="guildSelect" class="guild-select-native"/);
 assert.match(css, /\.guild-picker-menu/);
 assert.match(css, /\.guild-avatar img/);
});
