// Một schema global duy nhất: /announce, /gif và menu GIF có mặt trong cả Guild + BotDM.
// Không thể đăng ký trùng tên hai schema global khác nhau (DM/Guild), nên hợp nhất
// tùy chọn ping_users DM vào /announce; handler Guild bỏ qua tùy chọn này.
export function buildGlobalRegistry(commands, dmCommands) {
 const announceDm = dmCommands.find(c => c.name === 'announce');
 return commands.map(cmd => {
  const copy = structuredClone(cmd);
  delete copy.dm_permission; // Discord ưu tiên contexts cho lệnh global.
  copy.contexts = dmCommands.some(dm => dm.name === copy.name && dm.type === copy.type) ? [0, 1] : [0];
  if (copy.name === 'announce') {
   const pingUsers = announceDm?.options?.find(o => o.name === 'ping_users');
   if (pingUsers && !copy.options.some(o => o.name === 'ping_users')) copy.options.push(structuredClone(pingUsers));
  }
  return copy;
 });
}
