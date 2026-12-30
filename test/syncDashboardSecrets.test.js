import test from 'node:test';
import assert from 'node:assert/strict';
import { syncSecrets, MIN_LENGTH } from '../scripts/sync-dashboard-secrets.js';

const env = { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main', WRANGLER_COMMAND: 'deploy' };
for (const name of Object.keys(MIN_LENGTH)) env[name] = `gia-tri-${name}-`.padEnd(64, 'x');
const harness = (existing, { listStatus = 0, bulkStatus = 0 } = {}) => {
 const calls = [], logs = [];
 return { calls, logs, log: line => logs.push(line), run: (args, input) => {
  calls.push({ args, input });
  return args[1] === 'list' ? { status: listStatus, stdout: JSON.stringify(existing.map(name => ({ name }))) } : { status: bulkStatus, stdout: '' };
 } };
};

test('chỉ chuyển secret runtime còn thiếu, qua stdin và không log giá trị', () => {
 const h = harness(['BOT_TOKEN']);
 assert.equal(syncSecrets({ env, ...h }), 'synced');
 assert.deepEqual(Object.keys(JSON.parse(h.calls[1].input)), ['CLIENT_SECRET', 'SESSION_SECRET', 'NOW_PLAYING_PUSH_SECRET']);
 const visible = JSON.stringify([h.logs, h.calls.map(c => c.args)]);
 assert.ok(!visible.includes('gia-tri-'));
});
test('không ghi khi runtime đã đủ hoặc không đọc được danh sách', () => {
 const full = harness(Object.keys(MIN_LENGTH));
 assert.equal(syncSecrets({ env, ...full }), 'unchanged'); assert.equal(full.calls.length, 1);
 const broken = harness([], { listStatus: 1 });
 assert.equal(syncSecrets({ env, ...broken }), 'failed'); assert.equal(broken.calls.length, 1);
});
test('không chạy ngoài Cloudflare, nhánh khác hoặc preview; lỗi ghi không làm hỏng deploy', () => {
 for (const patch of [{ WORKERS_CI: '' }, { WORKERS_CI_BRANCH: 'thu' }, { WRANGLER_COMMAND: 'versions upload' }]) {
  const h = harness([]); assert.equal(syncSecrets({ env: { ...env, ...patch }, ...h }), 'skipped'); assert.equal(h.calls.length, 0);
 }
 assert.equal(syncSecrets({ env, ...harness([], { bulkStatus: 1 }) }), 'failed');
});
