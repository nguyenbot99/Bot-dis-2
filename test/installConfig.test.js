import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));

test('Botkeep cho phép đúng install script ffmpeg-static bản đã khóa', () => {
 const version = pkg.dependencies['ffmpeg-static'];
 assert.equal(version, '5.3.0');
 assert.equal(pkg.allowScripts[`ffmpeg-static@${version}`], true);
 assert.equal(lock.packages['node_modules/ffmpeg-static'].version, version);
});

test('lockfile tránh quay về các bản phụ đã có cảnh báo bảo mật', () => {
 for (const [name, minimum] of Object.entries({ axios: [1, 22, 0], 'follow-redirects': [1, 16, 2], parse5: [8, 1, 1], ws: [8, 23, 0] })) {
  const version = lock.packages[`node_modules/${name}`]?.version?.split('.').map(Number);
  assert.ok(version && version.length === 3, `${name} cần phiên bản xác định trong lockfile`);
  assert.ok(version.some((n, i) => n > minimum[i] && version.slice(0, i).every((v, j) => v === minimum[j])) || version.every((n, i) => n === minimum[i]), `${name} không được thấp hơn ${minimum.join('.')}`);
 }
});
