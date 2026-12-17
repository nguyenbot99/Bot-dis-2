import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { PlayerManager } from 'ziplayer';
import { ACTIVE_STREAM_TIMEOUT_MS, configureStreamLifetime } from '../src/streamLifetime.js';

test('ZiPlayer không tự hủy luồng đang phát sau 5 phút nhưng vẫn dọn sau 4 giờ', async () => {
 const manager = new PlayerManager();
 const player = await manager.create('123456789012345678', { maxStreamStore: 1, preload: { enabled: false } });
 try {
  const streams = player.runtimeGraph.streamManager;
  assert.equal(streams.options.streamTimeout, 5 * 60 * 1000);
  assert.equal(configureStreamLifetime(player), true);
  assert.equal(streams.options.streamTimeout, ACTIVE_STREAM_TIMEOUT_MS);
  const stream = new PassThrough();
  const id = streams.registerStream(stream, { id: 'GmQjcz0Nhks', title: 'Mix YouTube 55 phút', source: 'youtube' });
  const entry = streams.streams.get(id);
  entry.lastAccessed = Date.now() - 6 * 60 * 1000;
  streams.cleanupExpiredStreams();
  assert.equal(streams.streams.has(id), true, 'luồng ở phút thứ 6 phải còn sống');
  assert.equal(stream.destroyed, false);
  entry.lastAccessed = Date.now() - ACTIVE_STREAM_TIMEOUT_MS - 1000;
  streams.cleanupExpiredStreams();
  assert.equal(streams.streams.has(id), false, 'luồng thật sự bỏ quên >4h vẫn được giải phóng');
  assert.equal(stream.destroyed, true);
 } finally {
  manager.destroy();
 }
});

test('giữ TTL dài hơn nếu có và báo khi runtime không hỗ trợ', () => {
 const player = { runtimeGraph: { streamManager: { options: { streamTimeout: ACTIVE_STREAM_TIMEOUT_MS + 1000 } } } };
 assert.equal(configureStreamLifetime(player), true);
 assert.equal(player.runtimeGraph.streamManager.options.streamTimeout, ACTIVE_STREAM_TIMEOUT_MS + 1000);
 assert.equal(configureStreamLifetime({}), false);
});
