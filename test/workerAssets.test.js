import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../cloudflare-worker/worker.js';
import { handleDashboard } from '../cloudflare-worker/dashboard.js';

test('Worker lấy web nhạc qua ref main mới, không để cache đường dẫn cũ che bản CSS đã lưu', async () => {
 const oldFetch = globalThis.fetch;
 let requested = '';
 globalThis.fetch = async url => {
  requested = String(url);
  return new Response('<!doctype html><title>ZI LIGHT bản mới</title>', { status: 200 });
 };
 try {
  const res = await worker.fetch(new Request('https://music.example/'), {}, {});
  assert.equal(res.status, 200);
  assert.equal(requested, 'https://raw.githubusercontent.com/nguyenbot99/Bot-dis-2/refs/heads/main/web/index.html');
  assert.match(await res.text(), /ZI LIGHT bản mới/);
 } finally { globalThis.fetch = oldFetch; }
});

test('Worker lấy dashboard CSS từ cùng ref; không thay OAuth hoặc bí mật', async () => {
 const oldFetch = globalThis.fetch;
 let requested = '';
 globalThis.fetch = async url => {
  requested = String(url);
  return new Response('body{color:#fff}', { status: 200 });
 };
 try {
  const res = await handleDashboard(new Request('https://music.example/dashboard/style.css'), {});
  assert.equal(res.status, 200);
  assert.equal(requested, 'https://raw.githubusercontent.com/nguyenbot99/Bot-dis-2/refs/heads/main/dashboard/style.css');
  assert.match(await res.text(), /color:#fff/);
 } finally { globalThis.fetch = oldFetch; }
});
