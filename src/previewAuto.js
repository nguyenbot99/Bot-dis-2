import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PREVIEW_CHANNELS_FILE = join(root, '.runtime-preview-channels.json');
const FALLBACK_FILE = join(tmpdir(), 'bot-dis-2-preview-channels.json');
const validId = id => /^\d{17,22}$/.test(String(id));
const belongs = (host, root) => host === root || host === `www.${root}`;

// Không tải nội dung từ URL trong tin nhắn. Chỉ chuyển link bài công khai tới fixer
// cố định, không chuyển tham số theo dõi, thông tin đăng nhập hay cổng tùy chỉnh.
export function getFixedPreviewUrl(raw) {
 let url;
 try { url = new URL(raw); } catch { return null; }
 if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
 const host = url.hostname.toLowerCase();
 const p = url.pathname;
 let target;
 if (belongs(host, 'tiktok.com') || host === 'vm.tiktok.com' || host === 'vt.tiktok.com') {
  if (!/^\/(?:@[^/]+\/video\/\d+|[A-Za-z0-9_-]{7,})(?:\/)?$/i.test(p)) return null;
  // vxtiktok đã ngừng phục vụ; fxTikTok (tnktok) hỗ trợ link video và link rút gọn.
  target = 'tnktok.com';
 } else if (belongs(host, 'instagram.com')) {
  if (!/^\/(?:p|reel|reels)\/[A-Za-z0-9_-]{2,40}\/?$/i.test(p)) return null;
  target = 'www.ddinstagram.com';
 } else if (belongs(host, 'x.com') || belongs(host, 'twitter.com')) {
  if (!/^\/(?:[A-Za-z0-9_]{1,30}|i\/web)\/status\/\d{5,25}\/?$/i.test(p)) return null;
  target = 'fxtwitter.com';
 } else if (belongs(host, 'facebook.com')) {
  if (!/^\/(?:reel\/\d+|watch\/?|share\/(?:r|v|p)\/[A-Za-z0-9]+|[A-Za-z0-9.]+\/(?:videos|posts)\/[A-Za-z0-9._-]+)\/?$/i.test(p)) return null;
  target = 'www.facecot.com';
 } else if (host === 'fb.watch') {
  if (!/^\/[A-Za-z0-9_-]{4,}\/?$/.test(p)) return null;
  target = 'www.facecot.com';
 } else if (belongs(host, 'reddit.com')) {
  if (!/^\/r\/[A-Za-z0-9_]+\/comments\/[A-Za-z0-9]+(?:\/[^?#]*)?$/i.test(p)) return null;
  target = 'www.rxddit.com';
 } else if (host === 'bsky.app') {
  if (!/^\/profile\/[^/]+\/post\/[A-Za-z0-9]+\/?$/i.test(p)) return null;
  target = 'fxbsky.app';
 } else if (belongs(host, 'threads.net') || belongs(host, 'threads.com')) {
  if (!/^\/(?:@[^/]+\/post\/[A-Za-z0-9_-]+|share\/[A-Za-z0-9_-]+)\/?$/i.test(p)) return null;
  target = 'fixthreads.seria.moe';
 } else if (belongs(host, 'pinterest.com')) {
  if (!/^\/pin\/\d+\/?$/.test(p)) return null;
  target = 'pinterestez.com';
 } else if (belongs(host, 'pixiv.net')) {
  if (!/^\/(?:en\/artworks\/\d+|artworks\/\d+)\/?$/.test(p)) return null;
  target = 'phixiv.net';
 } else if (belongs(host, 'tumblr.com')) {
  if (!/^\/(?:[A-Za-z0-9_-]+\/\d+|[A-Za-z0-9_-]+\/post\/\d+)(?:\/[^?#]*)?$/.test(p)) return null;
  target = 'fxtumblr.com';
 } else return null;
 const fixed = new URL(`https://${target}${p}`);
 if (target === 'www.facecot.com' && /^\/watch\/?$/i.test(p) && /^\d+$/.test(url.searchParams.get('v') ?? '')) fixed.searchParams.set('v', url.searchParams.get('v'));
 return fixed.toString();
}

// Tự động chỉ với một link rõ ràng, không tác động tin có file, spoiler,
// quote/code, nhiều link, hoặc tin trả lời (tránh làm sai ngữ cảnh của người gửi).
export function planAutoPreview(message) {
 if (!message?.guildId || !message?.author || message.author.bot || message.webhookId || message.reference || message.attachments?.size || message.stickers?.size || message.poll) return null;
 const text = message.content;
 if (typeof text !== 'string' || !text || text.length > 1800 || /\|\||`|```|<https?:\/\//i.test(text)) return null;
 const links = [...text.matchAll(/https?:\/\/[^\s<>|]+/gi)];
 if (links.length !== 1) return null;
 const match = links[0];
 // Bỏ dấu câu ở cuối câu, không đưa chúng vào đường dẫn proxy.
 const raw = match[0].replace(/[.,!?;:]+$/, '');
 const fixed = getFixedPreviewUrl(raw);
 if (!fixed) return null;
 const updated = text.slice(0, match.index) + fixed + text.slice(match.index + raw.length);
 return updated.length <= 2000 ? { content: updated, fixed } : null;
}

export function createPreviewChannelStore({ primaryFile = PREVIEW_CHANNELS_FILE, backupFile = FALLBACK_FILE } = {}) {
 const channels = new Map();
 for (const file of [backupFile, primaryFile]) {
  try {
   if (!file || !existsSync(file)) continue;
   const parsed = JSON.parse(readFileSync(file, 'utf8'));
   if (parsed?.v !== 1 || !parsed.guilds || typeof parsed.guilds !== 'object') continue;
   for (const [gid, ids] of Object.entries(parsed.guilds)) {
    if (!validId(gid) || !Array.isArray(ids)) continue;
    channels.set(gid, new Set(ids.filter(validId).slice(0, 30)));
   }
  } catch { /* File cũ/không hợp lệ: để trống, không tự bật mọi kênh. */ }
 }
 function list(gid) { return [...(channels.get(String(gid)) ?? new Set())]; }
 function enabled(gid, channelId) { return list(gid).includes(String(channelId)); }
 function update(gid, channelId, on) {
  if (!validId(gid) || !validId(channelId)) throw new Error('ID server hoặc kênh không hợp lệ.');
  const next = new Set(list(gid));
  if (on && next.size >= 30 && !next.has(String(channelId))) throw new Error('Tối đa 30 kênh/server.');
  if (on) next.add(String(channelId)); else next.delete(String(channelId));
  const guilds = Object.fromEntries([...channels].map(([id, ids]) => [id, [...ids]]));
  if (next.size) guilds[String(gid)] = [...next]; else delete guilds[String(gid)];
  const content = JSON.stringify({ v: 1, guilds });
  // Phải lưu thành công ít nhất một bản trước khi xác nhận trong RAM.
  let saved = false;
  for (const file of [primaryFile, backupFile].filter(Boolean)) {
   try { writeFileSync(`${file}.tmp`, content); renameSync(`${file}.tmp`, file); saved = true; } catch { /* thử ổ dự phòng */ }
  }
  if (!saved) throw new Error('Không lưu được danh sách kênh; hãy kiểm tra quyền ghi của Botkeep.');
  if (next.size) channels.set(String(gid), next); else channels.delete(String(gid));
  return list(gid);
 }
 return { list, enabled, update };
}

// Webhook chỉ gửi tin đã thay link; tuyệt đối KHÔNG xóa tin gốc nếu bản thay
// không tạo được embed. Nếu gửi thành công nhưng embed lỗi, xóa bản webhook.
export async function relayFixedPreview(message, plan, { wait = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
 const channel = message.channel;
 const me = message.guild?.members?.me ?? await message.guild.members.fetchMe();
 if (!me.permissionsIn(channel).has(['ManageWebhooks', 'ManageMessages', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory'])) return 'missing_permissions';
 let webhookMessage;
 let hook;
 try {
  const hooks = await channel.fetchWebhooks();
  hook = hooks.find(h => h.owner?.id === message.client.user.id && h.name === 'Bot Preview Fixer');
  if (!hook) hook = await channel.createWebhook({ name: 'Bot Preview Fixer', reason: 'Xem trước link trong kênh đã bật /previewconfig' });
  webhookMessage = await hook.send({
   content: plan.content, username: String(message.member?.displayName ?? message.author.globalName ?? message.author.username).slice(0, 80),
   avatarURL: message.author.displayAvatarURL({ extension: 'png', size: 128 }),
   allowedMentions: { parse: [] },
  });
  // Discord gắn embed không đồng bộ. Chỉ xóa bản gốc sau khi thấy embed thật.
  for (let attempt = 0; attempt < 4; attempt++) {
   if (attempt) await wait(1800);
   const current = await channel.messages.fetch({ message: webhookMessage.id, force: true });
   // TikTok phải có media thật: thẻ chỉ có chữ "Notice"/lỗi proxy không được
   // xem là embed thành công, vì xóa tin gốc sẽ để lại một link hỏng.
   const hasPlayableTikTok = current.embeds?.some(e => e?.type === 'video' || e?.type === 'image' || e?.video?.url || e?.image?.url);
   const hasPreview = plan.fixed && new URL(plan.fixed).hostname === 'tnktok.com'
    ? hasPlayableTikTok
    : current.embeds?.length > 0;
   if (hasPreview) {
    await message.delete();
    return 'replaced';
   }
  }
 } catch {
  // Bất kỳ lỗi nào: giữ bản gốc; dọn bản webhook nếu có thể.
 }
 if (webhookMessage) await hook?.deleteMessage(webhookMessage.id).catch(() => {});
 return 'kept_original';
}
