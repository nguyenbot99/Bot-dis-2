// Dùng chung cho /health trên Render, không bao giờ chứa token/phiên người dùng.
export function buildHealthPayload(client, uptimeSec = process.uptime()) {
 const discordReady = Boolean(client.isReady());
 return { ok: discordReady, discordReady, uptimeSec: Math.floor(uptimeSec), guilds: client.guilds.cache.size };
}
