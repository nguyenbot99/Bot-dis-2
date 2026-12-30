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
