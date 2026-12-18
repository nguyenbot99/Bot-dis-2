import { readFile } from 'node:fs/promises';

// Emoji của ứng dụng (không cần slot emoji/quyền emoji của từng máy chủ).
// Giữ tên cố định để bot tái sử dụng sau restart, không tải lên thêm icon mỗi lần khởi động.
export const PLAYER_ICON_NAMES = Object.freeze({
 prev: 'bd_prev_v2',
 pause: 'bd_pause_v2',
 resume: 'bd_resume_v2',
 skip: 'bd_skip_v2',
 stop: 'bd_stop_v2',
 add: 'bd_add_v2',
 volume: 'bd_volume_v2',
 queue: 'bd_queue_v2',
 refresh: 'bd_refresh_v2',
 web: 'bd_web_v2',
 leave: 'bd_leave_v2',
 success: 'bd_success_v2',
 alert: 'bd_alert_v2',
 info: 'bd_info_v2',
 heart: 'bd_heart_v2',
 clock: 'bd_clock_v2',
 sparkle: 'bd_sparkle_v2',
 mail: 'bd_mail_v2',
 trash: 'bd_trash_v2',
 music: 'bd_music_v2',
 repeat: 'bd_repeat_v2',
});

let activeIcons = Object.create(null);

// Chỉ giữ ID (không cache ảnh PNG) để giới hạn RAM gói 512 MB.
export function setPlayerIconIds(iconIds = {}) {
 const next = Object.create(null);
 for (const [key, name] of Object.entries(PLAYER_ICON_NAMES)) {
  const id = iconIds[key];
  if (typeof id === 'string' && /^\d{17,20}$/.test(id)) next[key] = { id, name };
 }
 activeIcons = next;
}

export function playerEmojiText(key, fallback = '') {
 const emoji = activeIcons[key];
 return emoji ? `<:${emoji.name}:${emoji.id}>` : fallback;
}

export function decoratePlayerButton(button, key, label, fallbackLabel = label) {
 const emoji = activeIcons[key];
 button.setLabel(emoji ? label : fallbackLabel);
 if (emoji) button.setEmoji(emoji);
 return button;
}

// Lấy danh sách emoji ứng dụng; chỉ tạo các icon chưa có. Không yêu cầu env mới,
// không xóa/sửa icon khác. Nếu Discord lỗi hoặc hết slot, nút dùng nhãn chữ an toàn.
export async function syncPlayerIcons(application, { readIcon = readFile } = {}) {
 if (!application?.emojis?.fetch || !application?.emojis?.create) {
  return { loaded: 0, total: Object.keys(PLAYER_ICON_NAMES).length, created: 0, failed: 'unsupported' };
 }
 let existing;
 try {
  existing = await application.emojis.fetch();
 } catch (error) {
  return { loaded: 0, total: Object.keys(PLAYER_ICON_NAMES).length, created: 0, failed: String(error?.code ?? error?.name ?? 'fetch') };
 }
 const byName = new Map([...existing.values()].map(item => [item.name, item.id]));
 const ids = {};
 for (const [key, name] of Object.entries(PLAYER_ICON_NAMES)) {
  if (byName.has(name)) ids[key] = byName.get(name);
 }
 let created = 0;
 let failed = null;
 for (const [key, name] of Object.entries(PLAYER_ICON_NAMES)) {
  if (ids[key]) continue;
  try {
   const bytes = await readIcon(new URL(`../assets/player-icons/${key}.png`, import.meta.url));
   const emoji = await application.emojis.create({ name, attachment: bytes });
   ids[key] = emoji.id;
   created++;
  } catch (error) {
   failed = String(error?.code ?? error?.name ?? 'upload');
   // API bị giới hạn/từ chối: dừng để không bắn nhiều request lỗi liên tục.
   break;
  }
 }
 setPlayerIconIds(ids);
 return { loaded: Object.keys(ids).length, total: Object.keys(PLAYER_ICON_NAMES).length, created, failed };
}
