import 'dotenv/config';
import { REST, Routes } from 'discord.js';
import { commands, dmCommands, globalCommands } from '../src/commands.js';
import { resolveConfig } from '../src/policy.js';

// Đăng ký thủ công khi AUTO_DEPLOY_COMMANDS=false; bình thường bot tự đăng ký lúc ready.
const { token, guildId } = resolveConfig(process.env);
const devGuild = process.env.DEV_GUILD_ID || guildId;
const rest = new REST({ version: '10' }).setToken(token);
const clientId = (process.env.CLIENT_ID ?? '').trim() || (await rest.get(Routes.oauth2CurrentApplication())).id;
if (devGuild) {
 if (!/^\d{17,22}$/.test(devGuild)) throw new Error('DEV_GUILD_ID không hợp lệ.');
 await rest.put(Routes.applicationCommands(clientId), { body: dmCommands });
 await rest.put(Routes.applicationGuildCommands(clientId, devGuild), { body: commands });
 console.log(`Đã đăng ký ${commands.length} lệnh guild và ${dmCommands.length} lệnh DM.`);
} else {
 await rest.put(Routes.applicationCommands(clientId), { body: globalCommands });
 console.log(`Đã đăng ký ${globalCommands.length} lệnh global.`);
}
