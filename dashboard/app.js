const $ = id => document.getElementById(id);
const content = $('content');
const select = $('guildSelect');
const picker = $('guildPicker');
const pickerButton = $('guildPickerButton');
const pickerMenu = $('guildPickerMenu');
const pickerName = $('guildPickerName');
let pickerAvatar = $('guildPickerAvatar');
let me = null, page = 'overview', timer = null;
function el(tag, className, text) { const node = document.createElement(tag); if (className) node.className = className; if (text != null) node.textContent = text; return node; }
function card(title) { const box = el('article', 'card'); if (title) box.append(el('h2', '', title)); return box; }
function toast(msg, error = false) { const t = $('toast'); t.textContent = msg; t.className = `toast${error ? ' error' : ''}`; t.hidden = !msg; }
async function api(url, options = {}) {
 const response = await fetch('/dashboard/api' + url, { credentials: 'same-origin', ...options });
 const data = await response.json().catch(() => ({}));
 if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
 return data;
}
function currentGuild() { return select.value; }
function guildIconUrl(guild) {
 const icon = String(guild?.icon ?? '');
 if (!/^\d{17,22}$/.test(String(guild?.id ?? '')) || !/^[a-z0-9_]+$/i.test(icon)) return null;
 const extension = icon.startsWith('a_') ? 'gif' : 'webp';
 return `https://cdn.discordapp.com/icons/${guild.id}/${encodeURIComponent(icon)}.${extension}?size=64`;
}
function guildInitials(name) {
 const initials = String(name ?? '').trim().split(/\s+/).map(word => [...word].find(ch => /[\p{L}\p{N}]/u.test(ch)) ?? '').join('').slice(0, 2).toUpperCase();
 return initials || ([...String(name ?? '').trim()][0] ?? 'S');
}
function createGuildAvatar(guild) {
 const avatar = el('span', 'guild-avatar'), url = guildIconUrl(guild);
 if (url) {
  const img = el('img'); img.src = url; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
  img.addEventListener('error', () => { avatar.classList.add('guild-avatar-fallback'); avatar.replaceChildren(document.createTextNode(guildInitials(guild?.name))); }, { once: true });
  avatar.append(img);
 } else { avatar.classList.add('guild-avatar-fallback'); avatar.textContent = guildInitials(guild?.name); }
 return avatar;
}
function selectedGuild() { return me?.guilds?.find(guild => guild.id === select.value) ?? null; }
function setGuildPickerOpen(open, focusItem = false) {
 const shouldOpen = Boolean(open && !pickerButton.disabled && pickerMenu.childElementCount);
 pickerMenu.hidden = !shouldOpen;
 pickerButton.setAttribute('aria-expanded', String(shouldOpen));
 picker.classList.toggle('open', shouldOpen);
 if (shouldOpen && focusItem) (pickerMenu.querySelector('[aria-selected="true"]') ?? pickerMenu.querySelector('.guild-picker-option'))?.focus();
}
function syncGuildPicker() {
 const guild = selectedGuild(), avatar = createGuildAvatar(guild ?? { name: '?' });
 avatar.id = 'guildPickerAvatar'; avatar.setAttribute('aria-hidden', 'true'); pickerAvatar.replaceWith(avatar); pickerAvatar = avatar;
 pickerName.textContent = guild?.name ?? (me ? 'Chưa có server khả dụng' : 'Đăng nhập để chọn');
 pickerButton.disabled = !guild;
 pickerButton.title = guild ? `Server đang chọn: ${guild.name}` : pickerName.textContent;
 pickerMenu.querySelectorAll('.guild-picker-option').forEach(item => {
  const active = item.dataset.guildId === select.value;
  item.classList.toggle('selected', active); item.setAttribute('aria-selected', String(active));
  const check = item.querySelector('.guild-picker-check'); if (check) check.textContent = active ? '✓' : '';
 });
 if (pickerButton.disabled) setGuildPickerOpen(false);
}
function renderGuildPicker() {
 pickerMenu.replaceChildren();
 for (const guild of me?.guilds ?? []) {
  const item = el('button', 'guild-picker-option'); item.type = 'button'; item.dataset.guildId = guild.id;
  item.setAttribute('role', 'option'); item.setAttribute('aria-selected', String(guild.id === select.value));
  item.append(createGuildAvatar(guild), el('span', 'guild-picker-option-name', guild.name), el('span', 'guild-picker-check', guild.id === select.value ? '✓' : ''));
  item.addEventListener('click', () => chooseGuild(guild.id));
  pickerMenu.append(item);
 }
 syncGuildPicker();
}
function chooseGuild(id) {
 setGuildPickerOpen(false);
 if (select.value !== id) { select.value = id; select.dispatchEvent(new Event('change', { bubbles: true })); }
 else syncGuildPicker();
}
function matchesSettings(actual, expected) {
 return Number(actual?.defaultVolume) === expected.defaultVolume &&
  Array.isArray(actual?.previewChannels) && actual.previewChannels.length === expected.previewChannels.length &&
  expected.previewChannels.every(id => actual.previewChannels.includes(id));
}
function intro() {
 content.replaceChildren();
 const box = card('Đăng nhập để bắt đầu');
 box.append(el('p', '', 'Dùng tài khoản Discord có quyền Quản lý server. Dashboard chỉ hiển thị những server có bot.'));
 const link = el('a', 'primary', 'Đăng nhập với Discord ↗'); link.href = '/dashboard/login'; box.append(link); content.append(box);
}
async function setupRequired() {
 content.replaceChildren(); toast('');
 const box = card('Dashboard chưa được kích hoạt');
 box.append(el('p', '', 'Web nghe nhạc vẫn hoạt động. Một mục cấu hình Cloudflare chưa sẵn sàng; không cần Render.'));
 try {
  const response = await fetch('/dashboard/api/setup-status', { credentials: 'same-origin', cache: 'no-store' });
  const status = response.ok ? await response.json() : null;
  if (status?.ready === false && Array.isArray(status.missing) && status.missing.length) {
   box.append(el('p', 'setup-missing', `Cần kiểm tra (chỉ hiện TÊN mục, không hiện giá trị bí mật): ${status.missing.join(', ')}`));
  }
 } catch { /* Worker chưa cập nhật: vẫn để hướng dẫn chung. */ }
 const guide = el('a', 'primary', 'Xem hướng dẫn kích hoạt ↗');
 guide.href = 'https://github.com/nguyenbot99/Bot-dis-2/blob/main/docs/CLOUDFLARE-DASHBOARD.md';
 guide.target = '_blank'; guide.rel = 'noopener noreferrer';
 const home = el('a', 'ghost', 'Về trang nghe nhạc'); home.href = '/';
 const actions = el('div', 'actions'); actions.append(guide, home); box.append(actions); content.append(box);
}
async function loadOverview() {
 const d = await api('/overview');
 const grid = el('div', 'grid');
 for (const [value, label, klass] of [[d.online ? 'Online' : 'Offline', 'Kết nối Discord', d.online ? 'online' : 'offline'], [String(d.guilds), 'Server đã tham gia'], [String(d.commandCount), 'Lệnh đang đăng ký']]) {
  const box = card(); box.append(el('div', 'metric ' + (klass || ''), value), el('span', 'label', label)); grid.append(box);
 }
 const info = card('Một nơi quản lý, không đổi cách nghe nhạc');
 info.append(el('p', '', `Uptime: ${Math.floor(d.uptimeSec / 60)} phút · ${d.managedGuilds} server có thể quản lý. Cài đặt tự sửa embed và âm lượng được bot đọc thật; quyền điều khiển nhạc vẫn theo requester/owner và PIN Web Remote như cũ.`));
 const actions = el('div', 'actions');
 const invite = el('a', 'primary', 'Mời bot vào server ↗'); invite.href = d.inviteUrl; invite.target = '_blank'; invite.rel = 'noopener noreferrer'; actions.append(invite);
 if (d.supportUrl) { const support = el('a', 'ghost', 'Hỗ trợ ↗'); support.href = d.supportUrl; support.target = '_blank'; support.rel = 'noopener noreferrer'; actions.append(support); }
 info.append(actions); content.replaceChildren(grid, info);
}
async function loadSettings({ loaded = null, feedback = '' } = {}) {
 const guild = currentGuild(); if (!guild) { content.replaceChildren(card('Bạn chưa có server nào có thể quản lý.')); return; }
 const data = loaded ?? await api(`/guilds/${encodeURIComponent(guild)}/settings`);
 // Phải là form thật: nút type=submit trong <article> không phát sự kiện submit.
 const form = el('form', 'card');
 form.append(el('h2', '', 'Cài đặt server'), el('p', '', 'Chỉ hiển thị các setting có tác dụng thật trên bot. Dữ liệu lưu trong cơ sở dữ liệu và có lịch sử chỉnh sửa.'));
 for (const field of data.fields) {
  const wrap = el('section', 'setting'); wrap.append(el('div', 'setting-head', field.label), el('div', 'hint', field.description));
  if (field.type === 'channels') {
   const list = el('div', 'channel-list');
   if (!data.channels.length) list.append(el('span', 'hint', 'Không tìm thấy kênh chữ trong server này.'));
   for (const ch of data.channels) {
    const row = el('label', 'channel'), check = el('input'); check.type = 'checkbox'; check.name = 'previewChannels'; check.value = ch.id; check.checked = data.settings.previewChannels.includes(ch.id);
    row.append(check, el('span', '', '# ' + ch.name)); list.append(row);
   } wrap.append(list);
  } else if (field.type === 'integer') {
   const input = el('input'); input.type = 'number'; input.id = field.key; input.min = field.min; input.max = field.max; input.step = '1'; input.value = data.settings[field.key]; input.style.marginTop = '12px'; wrap.append(input);
  }
  form.append(wrap);
 }
 const action = el('div', 'actions'), save = el('button', 'primary', 'Lưu cài đặt');
 const saveStatus = el('span', 'save-status', feedback); saveStatus.setAttribute('role', 'status'); saveStatus.setAttribute('aria-live', 'polite');
 save.type = 'submit'; action.append(save, saveStatus, el('span', 'hint', 'Thay đổi kênh áp dụng sau tối đa vài giây; âm lượng mặc định áp dụng cho phiên nhạc mới.')); form.append(action);
 form.addEventListener('submit', async event => {
  event.preventDefault(); save.disabled = true; save.textContent = 'Đang lưu…'; toast('');
  saveStatus.className = 'save-status pending'; saveStatus.textContent = 'Đang lưu cài đặt…';
  let submitted = false;
  try {
   const patch = { previewChannels: [...form.querySelectorAll('input[name="previewChannels"]:checked')].map(x => x.value), defaultVolume: Number($('defaultVolume').value) };
   const saved = await api(`/guilds/${encodeURIComponent(guild)}/settings`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrf }, body: JSON.stringify(patch) });
   submitted = true;
   const confirmed = await api(`/guilds/${encodeURIComponent(guild)}/settings`);
   if (!matchesSettings(saved.settings, patch) || !matchesSettings(confirmed.settings, patch)) throw new Error('Chưa xác nhận được dữ liệu đã lưu.');
   await loadSettings({ loaded: confirmed, feedback: '✓ Đã lưu và xác nhận trong database.' });
  } catch (e) {
   const message = submitted ? 'Đã gửi yêu cầu lưu nhưng chưa xác nhận được. Tải lại trang để kiểm tra.' : e.message;
   saveStatus.textContent = message; saveStatus.className = 'save-status error'; toast(message, true);
  } finally { save.disabled = false; save.textContent = 'Lưu cài đặt'; }
 });
 const audit = card('Lịch sử thay đổi');
 if (!data.audit.length) audit.append(el('p', '', 'Chưa có bản ghi.'));
 for (const item of data.audit) audit.append(el('div', 'audit-row', `${new Date(item.created_at).toLocaleString('vi-VN')} · Người sửa: ${item.actor_id} · Từ ${JSON.stringify(item.old_settings)} → ${JSON.stringify(item.new_settings)}`));
 content.replaceChildren(form, audit);
}
async function loadMusic() {
 const guild = currentGuild(); if (!guild) { content.replaceChildren(card('Bạn chưa có server nào có thể quản lý.')); return; }
 const d = await api(`/guilds/${encodeURIComponent(guild)}/music`), box = card('Trạng thái phát · chỉ đọc');
 const head = el('div', 'music-head'); head.append(el('p', '', d.voiceChannelId ? `Voice: ${d.voiceChannelId}` : 'Chưa kết nối voice'), el('span', 'tag', d.paused ? 'Đang tạm dừng' : d.track ? 'Đang phát' : 'Đang nghỉ')); box.append(head);
 if (d.track) {
  const song = el('div', 'track'); song.append(el('span', 'track-index', '♫'));
  const details = el('div'); details.append(el('div', 'track-name', d.track.title), el('div', 'track-meta', [d.track.author, d.track.source, `${d.volume ?? 100}%`].filter(Boolean).join(' · '))); song.append(details); box.append(song);
 } else box.append(el('p', '', 'Hiện chưa có bài hát trong phiên phát.'));
 const queue = card(`Hàng đợi (${d.queue.length})`);
 if (!d.queue.length) queue.append(el('p', '', 'Chưa có bài tiếp theo.'));
 d.queue.forEach((t, i) => { const row = el('div', 'track'), info = el('div'); info.append(el('div', 'track-name', t.title), el('div', 'track-meta', [t.author, t.source].filter(Boolean).join(' · '))); row.append(el('span', 'track-index', String(i + 1).padStart(2, '0')), info); queue.append(row); });
 content.replaceChildren(box, queue);
}
async function loadCommands() {
 const list = await api('/commands' + (currentGuild() ? `?guildId=${encodeURIComponent(currentGuild())}` : '')), heading = card('Lệnh thực tế của bot');
 heading.append(el('p', '', `${list.length} lệnh được lấy trực tiếp từ registry discord.js. Tùy chọn bên dưới luôn theo schema hiện tại, không viết tay.`));
 const grid = el('div', 'commands');
 for (const cmd of list) {
  const box = el('article', 'command'); box.append(el('code', '', (cmd.type === 1 ? '/' : 'Apps · ') + cmd.name), el('p', '', cmd.description));
  for (const opt of cmd.options ?? []) box.append(el('span', 'option', `${opt.required ? '●' : '○'} ${opt.name} — ${opt.description}`));
  grid.append(box);
 } content.replaceChildren(heading, grid);
}
async function render() {
 clearInterval(timer); timer = null; toast('');
 document.querySelectorAll('[data-page]').forEach(button => button.classList.toggle('active', button.dataset.page === page));
 const names = { overview: 'Tổng quan', settings: 'Cài đặt server', music: 'Nhạc đang phát', commands: 'Tham khảo lệnh' }; $('heading').textContent = names[page];
 if (!me) { intro(); return; }
 content.replaceChildren(card('Đang tải dữ liệu…'));
 try { await ({ overview: loadOverview, settings: loadSettings, music: loadMusic, commands: loadCommands })[page](); }
 catch (e) { toast(e.message, true); content.replaceChildren(card('Không tải được dữ liệu. Hãy kiểm tra kết nối hoặc đăng nhập lại.')); return; }
 if (page === 'music') timer = setInterval(() => { if (!document.hidden && page === 'music') loadMusic().catch(e => toast(e.message, true)); }, 8000);
}
document.querySelectorAll('[data-page]').forEach(button => button.addEventListener('click', () => { page = button.dataset.page; void render(); }));
select.addEventListener('change', () => { syncGuildPicker(); void render(); });
pickerButton.addEventListener('click', () => setGuildPickerOpen(pickerMenu.hidden));
pickerButton.addEventListener('keydown', event => {
 if (['ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); setGuildPickerOpen(true, true); }
});
pickerMenu.addEventListener('keydown', event => {
 const items = [...pickerMenu.querySelectorAll('.guild-picker-option')], index = items.indexOf(document.activeElement);
 if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus(); }
 if (event.key === 'Home') { event.preventDefault(); items[0]?.focus(); }
 if (event.key === 'End') { event.preventDefault(); items.at(-1)?.focus(); }
});
picker.addEventListener('keydown', event => {
 if (event.key === 'Escape' && !pickerMenu.hidden) { event.preventDefault(); setGuildPickerOpen(false); pickerButton.focus(); }
});
picker.addEventListener('focusout', event => { if (!picker.contains(event.relatedTarget)) setGuildPickerOpen(false); });
document.addEventListener('click', event => { if (!picker.contains(event.target)) setGuildPickerOpen(false); });
$('logout').addEventListener('click', async () => {
 try { await api('/logout', { method: 'POST', headers: { 'X-CSRF-Token': me.csrf } }); } catch {} location.assign('/dashboard');
});
(async () => {
 try {
  me = await api('/me'); $('userTag').textContent = 'ID ' + me.id; $('logout').hidden = false;
  select.replaceChildren(); for (const guild of me.guilds) { const opt = el('option', '', guild.name); opt.value = guild.id; select.append(opt); }
  select.disabled = !me.guilds.length; renderGuildPicker(); await render();
 } catch (e) {
  if (/Dashboard chưa cấu hình/.test(e.message)) await setupRequired();
  else { intro(); if (!/Phiên đăng nhập/.test(e.message)) toast(e.message, true); }
 }
})();
