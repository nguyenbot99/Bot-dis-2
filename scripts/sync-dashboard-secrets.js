// Chạy bởi Wrangler `build.command` trong Cloudflare Workers Builds.
// Secret nhập ở Settings → Build chỉ có lúc deploy; script chuyển những mục runtime
// CÒN THIẾU sang chính Worker này. Không ghi đè secret đã có, không in giá trị.
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// Không chuyển NOW_PLAYING_PUSH_SECRET: đặt riêng ở Worker mà Botkeep chưa có sẽ làm web nhạc bị từ chối (401).
export const WORKER = 'bot-dis-2';
export const MIN_LENGTH = { CLIENT_SECRET: 8, SESSION_SECRET: 32, BOT_TOKEN: 30 };

const wrangler = (args, input) => spawnSync('npx', ['--yes', 'wrangler', ...args, '--name', WORKER], {
 input, encoding: 'utf8', timeout: 120_000, stdio: ['pipe', 'pipe', 'pipe'],
});

export function syncSecrets({ env = process.env, run = wrangler, log = console.log } = {}) {
 // Chỉ chạy khi deploy production trên Cloudflare; không chạy ở máy cá nhân, dry-run hay preview.
 if (env.WORKERS_CI !== '1' || env.WORKERS_CI_BRANCH !== 'main') return 'skipped';
 if (env.WRANGLER_COMMAND && env.WRANGLER_COMMAND !== 'deploy') return 'skipped';
 const names = Object.keys(MIN_LENGTH);
 const usable = names.filter(name => String(env[name] || '').trim().length >= MIN_LENGTH[name]);
 const absent = names.filter(name => !usable.includes(name));
 if (absent.length) log(`[dashboard] Build không có hoặc quá ngắn: ${absent.join(', ')}`);
 if (!usable.length) return 'none';

 const listed = run(['secret', 'list', '--format', 'json']);
 let existing;
 try { existing = JSON.parse(listed.stdout.slice(listed.stdout.indexOf('['))).map(item => item.name); } catch { existing = null; }
 if (listed.status !== 0 || !existing) {
  log('[dashboard] Không đọc được danh sách secret runtime; giữ nguyên, không ghi gì.');
  return 'failed';
 }
 const pending = usable.filter(name => !existing.includes(name));
 if (!pending.length) { log('[dashboard] Secret runtime đã có sẵn; không ghi đè.'); return 'unchanged'; }

 // Truyền qua stdin để giá trị không nằm trong tham số lệnh, file hay log.
 const result = run(['secret', 'bulk'], JSON.stringify(Object.fromEntries(pending.map(name => [name, env[name].trim()]))));
 if (result.status !== 0) {
  log(`[dashboard] Chưa chuyển được secret (mã ${result.status}); deploy vẫn tiếp tục.`);
  return 'failed';
 }
 log(`[dashboard] Đã chuyển sang runtime: ${pending.join(', ')}`);
 return 'synced';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
 try { syncSecrets(); } catch { console.log('[dashboard] Bỏ qua đồng bộ secret do lỗi; deploy vẫn tiếp tục.'); }
}
