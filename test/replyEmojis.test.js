import test from 'node:test';
import assert from 'node:assert/strict';
import { decorateBotReply } from '../src/replyEmojis.js';
import { setPlayerIconIds } from '../src/playerIcons.js';

const ids = {
 success: '123456789012345670', alert: '123456789012345671', info: '123456789012345672',
 clock: '123456789012345673', music: '123456789012345674', volume: '123456789012345675',
 heart: '123456789012345676', mail: '123456789012345677', skip: '123456789012345678',
};

test('icon phản hồi bot riêng thay emoji mặc định đầu câu và giữ nguyên tên bài/link', () => {
 try {
  setPlayerIconIds(ids);
  assert.equal(decorateBotReply('✅ Đã thêm bài'), `<:bd_success_v2:${ids.success}> Đã thêm bài`);
  assert.equal(decorateBotReply('⚠️ Chưa tìm thấy bài'), `<:bd_alert_v2:${ids.alert}> Chưa tìm thấy bài`);
  assert.equal(decorateBotReply('🎚️ Đã chỉnh 125%'), `<:bd_volume_v2:${ids.volume}> Đã chỉnh 125%`);
  assert.equal(decorateBotReply('❤️ Đã lưu bài'), `<:bd_heart_v2:${ids.heart}> Đã lưu bài`);
  assert.equal(decorateBotReply('📩 Đã gửi DM'), `<:bd_mail_v2:${ids.mail}> Đã gửi DM`);
  assert.equal(decorateBotReply('⏭️ Đã qua bài'), `<:bd_skip_v2:${ids.skip}> Đã qua bài`);
  assert.equal(decorateBotReply('Đã phát bài'), `<:bd_success_v2:${ids.success}> Đã phát bài`);
  assert.equal(decorateBotReply('Hiện chưa phát bài'), `<:bd_info_v2:${ids.info}> Hiện chưa phát bài`);
  assert.equal(decorateBotReply('Đang kết nối'), `<:bd_clock_v2:${ids.clock}> Đang kết nối`);
  assert.equal(decorateBotReply('https://example.com/✅'), `<:bd_info_v2:${ids.info}> https://example.com/✅`);
  assert.equal(decorateBotReply('✅ Đã phát **Bài 🎵 A**'), `<:bd_success_v2:${ids.success}> Đã phát **Bài 🎵 A**`);
  const custom = `<:bd_music_v2:${ids.music}> Đang phát`;
  assert.equal(decorateBotReply(custom), custom, 'không thêm icon hai lần');
 } finally { setPlayerIconIds(); }
});

test('khi emoji chưa được tạo hoặc thiếu ID, câu trả lời gốc vẫn nguyên vẹn', () => {
 setPlayerIconIds();
 assert.equal(decorateBotReply('✅ Đã thêm bài'), '✅ Đã thêm bài');
 assert.equal(decorateBotReply('Đã thêm bài'), 'Đã thêm bài');
 assert.equal(decorateBotReply('Lỗi không rõ', { tone: 'alert' }), 'Lỗi không rõ');
 assert.equal(decorateBotReply(null), null);
});
