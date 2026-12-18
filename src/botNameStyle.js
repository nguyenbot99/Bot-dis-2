// Chỉ áp dụng cho server mà chủ bot đã chỉ định; không sửa tên global hay server khác.
export const NAME_STYLE_GUILD_ID = '1452333642327261366';
export const NAME_STYLE_BODY = Object.freeze({
 display_name_font_id: 3,
 display_name_effect_id: 3,
 display_name_colors: [0xB388FF],
});

// Các trường style chưa có trong tài liệu bot API công khai: thử đúng một lần
// lúc sẵn sàng; Discord từ chối thì bot vẫn chạy bình thường và log mã lỗi.
// REST của discord.js đã dùng DISCORD_TOKEN của bot; không tự in hay đọc token.
export async function applyBotGuildNameStyle(client, guildId = NAME_STYLE_GUILD_ID) {
 if (!/^\d{17,20}$/.test(String(guildId))) return { status: 'skipped', reason: 'guild_id_invalid' };
 if (!client?.guilds?.cache?.has?.(guildId)) return { status: 'skipped', reason: 'not_in_guild' };
 if (typeof client?.rest?.patch !== 'function') return { status: 'skipped', reason: 'rest_unavailable' };
 try {
  const data = await client.rest.patch(`/guilds/${guildId}/members/@me`, { body: NAME_STYLE_BODY });
  const style = data?.display_name_styles;
  const confirmed = Number(style?.font_id) === NAME_STYLE_BODY.display_name_font_id
   && Number(style?.effect_id) === NAME_STYLE_BODY.display_name_effect_id
   && Array.isArray(style?.colors)
   && style.colors.length === NAME_STYLE_BODY.display_name_colors.length
   && style.colors.every((color, i) => Number(color) === NAME_STYLE_BODY.display_name_colors[i]);
  return { status: confirmed ? 'confirmed' : 'accepted_unverified' };
 } catch (err) {
  // Không log request hay Authorization; mã HTTP đủ để chẩn đoán 400/403/429.
  return { status: 'failed', code: String(err?.status ?? err?.code ?? err?.name ?? 'unknown') };
 }
}
