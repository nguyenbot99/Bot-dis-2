import { playerEmojiText } from './playerIcons.js';

// Thay emoji mở đầu của câu trả lời bằng icon của chính bot (không đụng đến
// tên bài, URL hoặc nội dung người dùng nằm giữa câu). Giữ câu chữ/lệnh y nguyên.
const LEADING_EMOJIS = Object.freeze({
 '✅': 'success', '☑️': 'success', '✔️': 'success',
 '❌': 'alert', '⚠️': 'alert', '🚫': 'alert',
 '💡': 'info', 'ℹ️': 'info', '🔍': 'info',
 '⏳': 'clock', '⏰': 'clock', '💤': 'clock',
 '🎵': 'music', '🎶': 'music', '🎧': 'music', '🎤': 'music', '▶️': 'resume', '⏸️': 'pause', '⏹️': 'stop',
 '⏭️': 'skip', '⏩': 'skip', '⏪': 'prev', '⏮️': 'prev',
 '❤️': 'heart', '💖': 'heart', '💕': 'heart',
 '📩': 'mail', '💌': 'mail', '📢': 'mail',
 '🗑️': 'trash', '➕': 'add',
 '🔊': 'volume', '🔉': 'volume', '🔇': 'volume', '🎚️': 'volume',
 '✨': 'sparkle', '🧬': 'sparkle', '⚡': 'sparkle',
 '🔁': 'repeat', '🔂': 'repeat', '🔀': 'repeat',
 '📋': 'queue', '📄': 'queue', '📚': 'queue', '💾': 'queue', '💿': 'music',
 '🌙': 'clock', '👋': 'leave', '🔒': 'alert', '🔓': 'success',
 '🔄': 'refresh', '🛑': 'stop', '🧹': 'trash', '🎞️': 'music',
 '🌧️': 'music', '🔥': 'sparkle', '🌊': 'music', '🍃': 'music', '☕': 'music',
 '🌀': 'music', '💎': 'sparkle', '📻': 'music',
});
const TOKENS = Object.keys(LEADING_EMOJIS).sort((a, b) => b.length - a.length);
const LEADING_RE = new RegExp(`^(\\s*)(${TOKENS.join('|')})(?=\\s|$)`, 'u');

function chooseTone(text) {
 if (/^(?:không|chưa|lỗi|hết hạn|thiếu|thất bại|không thể|hãy|vui lòng)(?=\s|$|[!.,:])/i.test(text)) return 'alert';
 if (/^(?:đang|sắp)(?=\s|$|[!.,:])/i.test(text)) return 'clock';
 if (/^(?:đã|bot đang|bắt đầu|tiếp tục|chế độ)(?=\s|$|[!.,:])/i.test(text)) return 'success';
 return 'info';
}

export function decorateBotReply(text, { tone = 'auto' } = {}) {
 if (typeof text !== 'string' || !text.trim() || /^<:[a-z_0-9]+:\d+>/i.test(text)) return text;
 const match = text.match(LEADING_RE);
 if (match) {
  const replacement = playerEmojiText(LEADING_EMOJIS[match[2]]);
  // Khi Discord chưa cấp ID, giữ nội dung cũ, không hiển thị mã <:name:id> giả.
  return replacement ? text.replace(LEADING_RE, (_, space) => `${space}${replacement}`) : text;
 }
 const key = tone === 'auto' ? chooseTone(text.trimStart()) : tone;
 const icon = playerEmojiText(key);
 return icon ? `${icon} ${text}` : text;
}
