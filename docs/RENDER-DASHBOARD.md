# Zi Light Dashboard trên Render — triển khai MVP

## Phân tích và giả định

- Repo là Node ESM >=22.12, `discord.js` 14 + ZiPlayer; một player voice toàn bot; 48 lệnh slash + 3 context menu, có `/previewconfig` và nhiều lệnh nhạc/tiện ích. Web cũ là một file tĩnh `web/index.html` được Express phục vụ ở `/`, API Now Playing/SSE, PIN Web Remote; Cloudflare Worker là kênh phát website khác. Không có DB/OAuth/render.yaml trước thay đổi này.
- Chọn **một Render Web Service** cho cùng tiến trình Discord + Express, dashboard ở `/dashboard`; trang chủ và API/PIN cũ giữ nguyên. Bản Cloudflare Worker/GitHub Pages cũ vẫn phục vụ trang nghe nhạc tĩnh, **không** tự có `/dashboard` OAuth: muốn vào dashboard phải dùng URL Render. Chỉ có hai setting thật: danh sách kênh tự sửa embed (bot đọc lại tối đa 3 giây) và âm lượng mặc định cho **phiên nhạc mới** (bot dùng khi `manager.create`). Không thêm nút điều khiển phát nhạc OAuth; điều khiển web cũ vẫn qua PIN.
- PostgreSQL ngoài (ví dụ Neon free) cho `guild_settings` + `guild_audit_logs`; không dùng SQLite hay file cục bộ trên Render. Không có DB hoặc OAuth thì dashboard trả 503, bot vẫn chạy (Botkeep giữ file cấu hình cũ). Session là cookie mã hóa AES-256-GCM httpOnly Secure SameSite=Lax tối đa ~59 phút (hết hạn OAuth thì đăng nhập lại); OAuth state cookie 5 phút, CSRF header + Origin cho thao tác ghi. Không lưu token Discord/OAuth vào DB hoặc log.
- Theo yêu cầu không vượt bot-check: bỏ cơ chế YouTube cookie/PoToken/BotGuard/SABR dự phòng. Chỉ thử phát công khai một lần bằng HLS; 403/429 trả lỗi thân thiện và không remap sang SoundCloud. Điều này có thể làm một số video trước đây phát được trở nên không phát được. Không khẳng định đã thử trực tiếp trên Render hay Discord.

## Các file (mã nguồn đầy đủ, không pseudocode)

| File | Vai trò |
| --- | --- |
| `index.js` | Health, vòng đời HTTP tùy PORT, settings bot đọc, global/dev command sync, mount dashboard |
| `src/dashboard.js` | Discord OAuth2, session cookie, kiểm tra quyền server mỗi API request, CSRF, rate limit, API settings/audit/music/commands |
| `dashboard/index.html` | Khung dashboard riêng, không đụng `web/index.html` |
| `dashboard/style.css` | Token màu và responsive dashboard cùng phong cách website |
| `dashboard/app.js` | Các trang overview/settings/music/commands và form lưu setting thật |
| `src/guildSettings.js` | Schema settings, PostgreSQL + cache TTL 3 giây + audit, fallback Botkeep |
| `db/001_dashboard.sql` | Migration hai bảng và index |
| `src/health.js` | Chuẩn hóa JSON /health |
| `src/globalRegistry.js` | Gộp schema global Guild/BotDM để không trùng tên lệnh |
| `src/commands.js`, `scripts/register.js` | Registry/lệnh auto hoặc thủ công |
| `package.json`, `package-lock.json` | Thêm driver `pg` phiên bản khóa trong lockfile |
| `src/youtubeNative.js`, `src/sourceErrorPolicy.js` | Chỉ dùng HLS công khai, không cookies/PoToken, không tự nhảy bài khi YouTube lỗi |
| `render.yaml`, `.env.example`, `README.md` | Cấu hình triển khai và hướng dẫn |
| `test/dashboard.test.js`, `test/youtubeNative.test.js` | Kiểm thử quyền, CSRF, health, lỗi nguồn |

Toàn bộ code hoàn chỉnh nằm tại đúng các file trên trong repo và ZIP; `npm test` là bộ kiểm thử đầy đủ. Không commit `.env`, private key hay token.

## Biến môi trường

| Biến | Ví dụ an toàn | Bắt buộc | Mục đích |
| --- | --- | --- | --- |
| `DISCORD_TOKEN` | *(đặt secret trong Render)* | Bot | Discord bot token |
| `CLIENT_ID` | `123456789012345678` *(thay bằng Application ID thật)* | Dashboard | OAuth client ID / link mời bot |
| `CLIENT_SECRET` | *(đặt secret trong Render)* | Dashboard | OAuth authorization-code exchange |
| `SESSION_SECRET` | *(chuỗi ngẫu nhiên tối thiểu 32 ký tự, đặt secret trong Render)* | Dashboard | Mã hóa cookie session; thay đổi sẽ đăng xuất mọi người |
| `DATABASE_URL` | `postgresql://USER:PASSWORD@HOST/DB?sslmode=require` *(chỉ là khuôn mẫu)* | Dashboard | PostgreSQL ngoài; bảng được tạo từ migration ở startup |
| `DASHBOARD_URL` | `https://zi-light-bot-dashboard.onrender.com` *(phải là URL thực tế)* | Dashboard | Origin kiểm tra CSRF và OAuth redirect |
| `PORT` | *Render tự cấp; không khai báo trong render.yaml* | Web | Có PORT mở HTTP `0.0.0.0:$PORT`; không có PORT chỉ chạy bot |
| `NODE_VERSION` | `22.12.0` | Render | Đáp ứng voice engine |
| `AUTO_DEPLOY_COMMANDS` | `true` | Không | `false` tắt auto; alias cũ AUTO_REGISTER giữ khi không đặt biến mới |
| `DEV_GUILD_ID` | *(trống hoặc ID server thử nghiệm)* | Không | Có thì sync lệnh vào guild dev, không có sync global |
| `GUILD_ID` | *(trống)* | Không | Chế độ legacy chỉ dùng bot trong server đó; nếu có thì sync lệnh guild-scoped |
| `PREVIEW_AUTO_ENABLED` | `0` | Không | `1` sau khi bật Message Content intent trên Developer Portal |
| `SUPPORT_URL` | *(trống hoặc URL HTTPS)* | Không | Link hỗ trợ trên Overview; trống thì ẩn |
| `NOW_PLAYING_PUSH_URL`, `NOW_PLAYING_PUSH_SECRET` | `off` / *(trống)* | Không | Blueprint đặt `NOW_PLAYING_PUSH_URL=off` để **không đẩy trạng thái sang Worker cũ**; chỉ cấu hình URL và secret nếu chủ động dùng Worker |

**Discord Developer Portal → OAuth2 → Redirects:** thêm **CHÍNH XÁC** `<DASHBOARD_URL>/dashboard/callback`, không slash cuối. Nếu URL Render thực tế là `https://zi-light-bot-dashboard.onrender.com`, redirect cần đăng ký là `https://zi-light-bot-dashboard.onrender.com/dashboard/callback`. Scope được code yêu cầu: `identify guilds`; không dùng user token thay bot token. Mời bot bằng link lấy từ dashboard Overview (bot + applications.commands, quyền tối thiểu được tính từ tính năng đang dùng).

## Các bước deploy

1. Trên Discord Developer Portal tạo bot/app và lấy Application ID + Client Secret (không gửi cho ai). Bật Message Content intent **chỉ nếu muốn tự sửa embed**.
2. Tạo Postgres ngoài (ví dụ gói free Neon) và lấy chuỗi `DATABASE_URL` TLS. Render free Postgres hết hạn sau 30 ngày, không nên dùng làm kho dữ liệu lâu dài nếu không nâng cấp. [1](https://render.com/docs/free)
3. Tạo Render Blueprint từ repo `render.yaml` hoặc Render Web Service: build `npm ci --omit=dev`, start `node index.js`, runtime Node >=22.12, health `/health`. Đặt tất cả secret trong Environment của Render (`sync:false` trong blueprint); **không** đưa secret vào `render.yaml`/Git.
4. Lấy URL Render thực tế (ví dụ `https://zi-light-bot-dashboard.onrender.com`), đặt `DASHBOARD_URL` bằng URL đó và khai báo redirect tương ứng ở Developer Portal. Để trống `GUILD_ID`/`DEV_GUILD_ID` cho global; global commands có thể chậm hiện. Đặt `DEV_GUILD_ID` nếu thử nghiệm nhanh.
5. Deploy, chờ `/health` trả HTTP 200 với `{ "ok": true, "discordReady": true, "uptimeSec": ..., "guilds": ... }`; nếu Discord chưa ready là 503. Trang chủ `/` vẫn là Now Playing; `/dashboard` là khu vực riêng.
6. Đăng nhập OAuth, chọn server bot đã tham gia và tài khoản có Manage Guild/Administrator (chủ bot có quyền override nếu cũng có guild trong danh sách của mình). Thử lưu kênh tự sửa embed, đợi tối đa 3 giây rồi gửi link trong kênh để kiểm tra; bật `PREVIEW_AUTO_ENABLED=1` nếu đã bật intent. Thử âm lượng mặc định bằng **phiên mới** sau khi stop/leave.

## Checklist kiểm thử và trường hợp âm tính

- [ ] Render khởi động, `/health` 200 khi Discord ready và 503 khi chưa ready; không có PORT thì không mở HTTP.
- [ ] Lệnh global xuất hiện (hoặc lệnh guild khi dùng DEV_GUILD_ID); `/gif`, `/announce` vẫn hoạt động trong DM theo schema global hợp nhất; thử trên Discord thật vì test unit không gọi API Discord.
- [ ] OAuth callback đúng state, session cookie httpOnly Secure SameSite=Lax; state sai/code sai bị từ chối. Logout không dùng được session đã xóa cookie.
- [ ] User thiếu Manage Guild/Admin và không phải chủ bot không thấy/sửa server; bot không ở server cũng không quản trị được. Truy cập chéo ID trên GET/PATCH/music trả 403; không cookie trả 401; thiếu CSRF/Origin trả 403.
- [ ] Đổi previewChannels từ dashboard: trong vòng 3 giây bot nhận link mới trong kênh chọn, không nhận ở kênh khác. Slash `/previewconfig` và dashboard cùng đọc DB. Thiếu quyền webhook thì giữ tin gốc.
- [ ] Đổi defaultVolume, mở **phiên voice mới** và xem volume thực tế (không ghi đè âm lượng phiên đang chạy). Audit có người sửa/thời gian/before/after.
- [ ] Khi đang phát trong voice, trang Music chỉ đọc thấy bài/queue đúng guild; guild khác không lấy được dữ liệu bằng API dashboard.
- [ ] YouTube 403/429: bot trả lỗi tiếng Việt, không crash, không cookie/proxy/PoToken, không tự phát SoundCloud. Video công khai vẫn thử HLS gốc; nếu nguồn chặn thì không hứa phát được.
- [ ] DB tắt: dashboard 503, bot không bị dừng; sửa setting không được báo thành công giả. Xóa dữ liệu local sau redeploy: dashboard settings/audit vẫn còn trong DB.

## Giới hạn Render free và đường nâng cấp

Render free Web Service spin down sau ~15 phút không có inbound traffic, mất trạng thái RAM/queue, wake-up chậm, **không phù hợp treo voice 24/7**. Filesystem ephemeral, không có disk bền vững; gói free có 750 giờ/tháng/workspace. Render free Postgres hết hạn sau 30 ngày; nên dùng PostgreSQL ngoài có gói free riêng cho MVP và giữ backup. [1](https://render.com/docs/free) Ví dụ Neon có gói free PostgreSQL nhưng vẫn có quota và auto scale-to-zero. [3](https://neon.com/faqs/best-free-low-cost-managed-postgres-services) Tăng cấp lên Web Service always-on khi cần voice 24/7, dùng Postgres bền vững/backup và tách bot thành Background Worker trả phí nếu muốn độc lập web. Không dùng monitor ngoài để lách sleep/quota của host.
