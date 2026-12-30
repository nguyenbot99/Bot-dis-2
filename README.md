# Zi Light Music Bot

Bot Discord Music bằng JavaScript ESM, discord.js v14 và ZiPlayer. Thiết kế cho **một guild / một phiên voice**, ưu tiên tiết kiệm tài nguyên, không cam kết RAM <256 MB hoặc uptime 24/7 trên host miễn phí.

## 1. Phiên bản và yêu cầu thực tế

- **Node >=22.12.0**, đề xuất Node 22 LTS; npm và Linux x64 có truy cập outbound HTTPS + Discord voice UDP.
- discord.js 14.27.0, ziplayer 1.0.4, @discordjs/voice 0.19.2; toàn bộ dependency trực tiếp ghim phiên bản trong package.json, dependency bắc cầu cố định qua package-lock.json.
- Không hỗ trợ Node 18/20 trong cấu hình này: dependency voice hiện tại đòi Node >=22.12.0. Không dùng `--force` để bỏ qua engines.
- Plugin nguồn là `@ziplayer/plugin`, cần cài riêng ngoài `ziplayer`.
- `opusscript` dễ cài nhưng tốn CPU hơn native Opus. Không cài đồng thời nhiều encoder khi chưa đo. `ffmpeg-static` tải binary trong quá trình `npm ci`; `package.json` chỉ cho phép install script của đúng `ffmpeg-static@5.3.0` để npm mới trên Botkeep không bỏ qua bước này. Nếu log vẫn báo chưa được phép, kiểm tra Botkeep đã deploy **code mới** chứ không chỉ Restart bản cũ.

Tham khảo upstream đã đối chiếu khi xây dựng:
https://github.com/ZiProject/ZiPlayer/tree/main
https://github.com/ZiProject/ZiPlayer/blob/main/README.md

Bản main có thể khác bản npm phát hành. Mã dùng API của **npm 1.0.4**. Plugin import trực tiếp hai module dist trong gói đã ghim để tránh nạp toàn bộ TTS/Spotify qua barrel; đây là đường dẫn nội bộ, phải kiểm tra lại khi nâng phiên bản.

## 2. Cài đặt

```sh
node --version
npm ci --omit=dev
cp .env.example .env
```

Điền trong `.env` (trên **botkeep.cloud** chỉ cần cấu hình `DISCORD_TOKEN` trong phần Environment/Token là chạy được ngay):
- DISCORD_TOKEN: Bot Token từ Discord Developer Portal (cũng chấp nhận alias `BOT_TOKEN`).
- CLIENT_ID: *(tùy chọn)* Application ID — nếu để trống, bot/script tự lấy từ token.
- GUILD_ID: *(tùy chọn)* Khóa bot vào một server. Nếu có, lệnh đăng ký vào guild đó. Để trống để đăng ký global và phục vụ server có bot (vẫn tối đa một phiên voice đồng thời).
- DEV_GUILD_ID: *(tùy chọn)* Guild thử nghiệm để lệnh cập nhật nhanh, được ưu tiên hơn GUILD_ID khi đăng ký.
- AUTO_DEPLOY_COMMANDS: *(mặc định `true`)* bot tự đăng ký lúc ready. `false` thì dùng `npm run register` thủ công; AUTO_REGISTER vẫn được chấp nhận nếu không đặt biến mới.
- PORT: **chỉ khi có PORT mới mở HTTP trên 0.0.0.0:$PORT** (Render tự cấp). Không có PORT thì chạy như Background Worker; trang web không mở trong tiến trình này.
- NODE_OPTIONS: giới hạn old-space 128 MB; KHÔNG giới hạn tổng RAM.

Khởi chạy (lệnh slash sẽ tự đăng ký khi bot online, hoặc chạy `npm run register` thủ công nếu đặt `AUTO_REGISTER=false`):

```sh
npm start
```

Script start chính xác là `node index.js`. Không cần build TypeScript. **Khuyến nghị cho web đang chạy Cloudflare + bot Botkeep:** [docs/CLOUDFLARE-DASHBOARD.md](docs/CLOUDFLARE-DASHBOARD.md) — dashboard cùng origin tại `/dashboard`, cài đặt/audit lưu Cloudflare D1; phải deploy Worker bằng Wrangler/Git integration và cấu hình secrets/binding. **Tùy chọn khác** nếu chủ động dùng Render + PostgreSQL: [docs/RENDER-DASHBOARD.md](docs/RENDER-DASHBOARD.md). Hai backend cài đặt độc lập, không tự đồng bộ/migrate giữa D1 và PostgreSQL; trang chủ `/` giữ nguyên.

## 3. Cấu hình Discord

1. Tạo application và bot trong Developer Portal; copy token vào biến môi trường bí mật.
2. OAuth2 URL Generator: scope `bot`, `applications.commands`.
3. Chỉ cấp View Channels, Connect, Speak; không cần Administrator.
4. Mời bot vào server; khi ready bot tự đăng ký lệnh (DEV_GUILD_ID/GUILD_ID thì guild-scoped, không có thì global và có thể mất thời gian mới hiện trên Discord).
5. Chỉ khi muốn **tự sửa link trong kênh**: bật **Message Content Intent** ở Developer Portal → Bot → Privileged Gateway Intents, rồi đặt `PREVIEW_AUTO_ENABLED=1` trên Botkeep và Restart. Nếu chưa bật ở Portal, **đừng đặt biến này**: Gateway có thể từ chối kết nối bot. Không cần bật Presence/Server Members. Không bật thì `/preview` thủ công vẫn chạy, bot nhạc không bị ảnh hưởng.
6. Vào kênh voice thường rồi `/play query: tên bài`.

Lệnh (48 lệnh slash trên Server + 3 lệnh Menu ngữ cảnh chuột phải/chạm giữ `▶️ Phát / Thêm nhạc`, `🎞️ Đổi video sang GIF` & `🖼️ Soi Avatar 4K` + bộ lệnh DM `/gif` cho mọi thành viên & `/announce` dành riêng cho Chủ Bot): `/help`, `/gif [video] [url] [caption] [caption_style] [start] [duration] [speed] [quality] [private]`, `/avatar [user] [type]`, `/lock [channel] [mode] [reactions] [role]`, `/unlock [channel] [revert_normal] [role]`, `/announce [channel] [message] [ping_role] [ping_everyone] [style] [auto_react]`, `/spamtag [user] [action] [count] [message] [interval]`, `/join`, `/leave`, `/247 [mode:on|off]`, `/radio station`, `/vibe mode`, `/ambient mode [level]`, `/tts text [lang] [voice] [slow]`, `/sfx effect`, `/fav action [query] [position]`, `/mixtape action [name] [query] [position]`, `/savequeue [destination] [title]`, `/preview url`, `/previewconfig action [channel]`, `/webkey [action]`, `/sleeptimer [minutes] [after_track] [leave_voice]`, `/autoplay [mode:on|off]`, `/play query [next]`, `/search query [next]`, `/dedicate query to [message]`, `/similar`, `/replay`, `/grab`, `/pause`, `/resume`, `/skip [to]`, `/previous`, `/seek time`, `/stop`, `/loop mode:off|track|queue`, `/shuffle`, `/move from to`, `/remove position:1–20`, `/clear`, `/volume percent:0–200`, `/queue`, `/history`, `/nowplaying`, `/lyrics [query]`, `/stats [scope]`, `/ping` *(Discord không cho dấu `/` trong tên lệnh nên 24/7 được đặt là `/247`)*.
Lệnh phản hồi riêng cho người dùng; chỉ người cùng voice và là người yêu cầu bài đang phát mới điều khiển được (không có ngoại lệ cho admin). Quyền áp dụng cả /play khi đã có phiên phát, pause/resume/skip/stop/loop/shuffle/volume/remove. Khi chuyển bài, quyền đi theo requestedBy của bài mới. Trong khoảng chuyển bài, quyền giữ theo bài trước; trước bài đầu tiên dùng người tạo phiên. `/help`, `/queue`, `/nowplaying` và `/ping` là lệnh xem thông tin, không bị giới hạn này. `/queue` hiển thị 10 bài; không gửi mention từ tiêu đề. Trên Render, phiên voice/queue chỉ ở RAM và mất khi restart; trên Botkeep, cơ chế khôi phục phiên cũ vẫn được giữ.

## 4. Chính sách tiết kiệm tài nguyên

- Một phiên voice cùng lúc (bất kể bot ở bao nhiêu guild); queue tối đa 50 bài, bài tối đa 180 phút; không tải toàn bộ media vào RAM. Preload/crossfade tắt, FFmpeg chạy theo luồng. Bot hỗ trợ YouTube native công khai, SoundCloud/Spotify, tệp nhạc/video, TTS/SFX, 24/7, Web Audio và PIN Remote.
- Quyền phát nhạc theo requester hiện tại; chủ bot có override. Không cấp quyền điều khiển nhạc cho dashboard OAuth: trang nhạc chỉ đọc, điều khiển web cũ vẫn phải dùng mã PIN `/webkey`.
- Bản này đã bỏ đường YouTube cookie/PoToken/BotGuard/SABR fallback. Nếu YouTube trả 403/429, báo lỗi và không tự đổi bài/nguồn. **Đánh đổi:** một số video trước đây phát được qua SABR giờ có thể không phát; phải kiểm tra thực nghiệm trên Render/Botkeep.
- Trên Render: queue và phiên phát chỉ trong RAM; file nháp GIF và cache trong thư mục tạm hệ điều hành, favorites/stats/mixtapes tạm mất khi máy restart (chỉ dùng backup Worker nếu bạn tự bật). Dashboard Render dùng PostgreSQL; dashboard Cloudflare với Botkeep dùng D1 và đồng bộ HTTPS có secret. Hai nơi lưu không tự chia sẻ dữ liệu. Botkeep vẫn giữ cơ chế khôi phục sẵn có.
- **512 MB là ngân sách cần kiểm thử, không phải cam kết.** Node heap, Opus, plugin, kết nối DB và FFmpeg cùng tiêu thụ RAM; Render free có thể ngủ hoặc bị dừng.

## 5. botkeep.cloud / Pterodactyl

Chưa xác minh chính sách gói Free hiện tại của botkeep.cloud. Chỉ triển khai nếu gói cho Node 22+, tiến trình liên tục, đủ RAM/CPU, outbound UDP voice và tải ffmpeg. Nếu không có thì không tương thích dù web health vẫn hoạt động.

botkeep.cloud / Pterodactyl:
1. Kết nối repo GitHub hoặc upload mã nguồn dự án (không upload `node_modules` hay `.env`), chọn Node >=22.12.0.
2. Dán Bot Token vào biến môi trường `DISCORD_TOKEN` trên panel (trên botkeep.cloud chỉ cần mỗi `DISCORD_TOKEN`; `GUILD_ID` là tùy chọn nếu muốn khóa cứng vào 1 server ID 17–20 chữ số).
3. Startup command: `npm start` (`node index.js`). Khi online, bot tự đồng bộ lệnh slash cho server của bạn mà không cần chạy bước `register` riêng.
4. Khi cập nhật code mới trên GitHub, mở tab **GitHub** trên panel Botkeep để pull phiên bản mới về rồi Restart (nút Redeploy không tự kéo commit mới từ GitHub).
5. Bật restart-on-crash của panel, tránh chạy thêm PM2 trong container RAM thấp.

**/preview & tự sửa embed (kiểu Keto):** `/preview url` dùng được trong mọi kênh; nếu ảnh/video công khai nhỏ thì gửi tệp thật, nếu không tải được sẽ gửi **một link fixer** để Discord thử tạo thẻ video/ảnh phát ngay trong chat. TikTok, Instagram, X, Facebook, Reddit, Bluesky, Threads, Pinterest, Pixiv, Tumblr được hỗ trợ theo đường dẫn bài đăng; YouTube dùng embed gốc của Discord vì thường ổn định hơn. Dịch vụ fixer bên thứ ba có thể chậm/hỏng, link private/NSFW có thể không hiện; không bảo đảm giống Keto 100%. Link gửi tới fixer có thể được dịch vụ bên thứ ba xử lý, bot loại bỏ các tham số theo dõi khi thay link.

**Bật tự sửa theo kênh:** Mặc định **tắt hết**, không đọc các kênh khác. (1) Bật Message Content intent trên Discord Developer Portal và `PREVIEW_AUTO_ENABLED=1` trên Botkeep rồi Restart; (2) cấp bot **View Channel, Send Messages, Embed Links, Read Message History, Manage Webhooks, Manage Messages** trong kênh cần dùng; (3) quản trị server dùng `/previewconfig action:add channel:#kenh`, `action:remove` để tắt hoặc `action:list` để xem. Chỉ người có quyền Manage Server được cài. Bot chỉ thay tin **một link** có bài đăng công khai, bỏ qua tin chứa nhiều link, file, spoiler, reply, bot/webhook. Tin được đăng lại qua webhook hiển thị tên/avatar người gửi, không ping tự động; bot **chỉ xóa tin gốc khi đã thấy embed trong tin thay thế**; nếu lỗi sẽ cố xóa bản webhook và giữ tin gốc. Không dùng cho nội dung nhạy cảm; link được chuyển sang dịch vụ bên thứ ba. Khi có DATABASE_URL, danh sách kênh lưu PostgreSQL. Trên Botkeep, nếu cấu hình URL và shared secret Cloudflare rõ ràng theo `docs/CLOUDFLARE-DASHBOARD.md`, bot đọc/lưu trong D1 (cache tối đa 3 giây khi kết nối ổn định); khi Worker lỗi sau khi hết cache, auto-preview tạm dừng (fail-closed) và **không xác nhận ghi thành công giả**. Nếu không cấu hình hai nguồn trên, bot vẫn dùng file local như trước (Render dùng `/tmp`, Botkeep dùng `.runtime-preview-channels.json` và `/tmp`). Chưa xác nhận hoạt động thực tế trên Botkeep/Discord.

**Font tên bot trong server:** Lúc bot ready, bot thử áp dụng font `3`, hiệu ứng `3` và màu `#B388FF` cho server `1452333642327261366` bằng Discord REST đã đăng nhập (không cần `node -e`, token thứ hai hoặc đổi startup command). Chỉ áp dụng nếu bot đang có mặt trong server đó. Xem log `[font-tên-bot]`: chỉ báo xác nhận nếu Discord thực sự trả về `display_name_styles` khớp; nếu Discord từ chối/không trả trường này, bot vẫn chạy nhạc bình thường. Các trường style hiện không nằm trong tài liệu bot API công khai và có thể thay đổi; cấu hình này không đổi tên bot ở server khác.

**Icon riêng Discord:** Bot tự tải 21 ảnh PNG nhỏ trong `assets/player-icons/` lên **Application Emojis** một lần rồi tái sử dụng khi restart; không cần quyền emoji trong server hoặc biến môi trường mới. Sau khi cập nhật code và khởi động, kiểm tra log `[icon-nhạc] 21/21 icon riêng đã sẵn sàng`. Nếu API Discord chặn hoặc mất kết nối, nút vẫn dùng nhãn chữ và hoạt động bình thường; không tự ý dùng emoji mặc định của điện thoại. Các phản hồi slash, cảnh báo và thao tác trên bảng nhạc dùng icon cùng bộ này; khi API chưa nạp xong, câu chữ/emoji cũ vẫn giữ nguyên để không hỏng tương tác. Bản icon v2 bỏ vệt phản quang mảnh gây cảm giác như sợi tóc; bot tạo emoji ID mới cho bản v2, giữ emoji v1 để tin nhắn cũ không bị hỏng.

Không tự ping hoặc mở nhiều web worker. Khi có PORT, `GET /health` trả JSON `{ok, discordReady, uptimeSec, guilds}` (200 khi ready, 503 khi chưa ready); không có PORT thì không mở HTTP. `GET /healthz` vẫn giữ endpoint cũ; `GET /` phục vụ giao diện Website **Now Playing** kiểu Ziji V10, `GET /api/now-playing` trả JSON và `GET /api/now-playing/events` phát luồng SSE thời gian thực. Endpoint bind `0.0.0.0`. Health endpoint không chứng minh audio hoạt động và **không vượt được sleep/time quota/termination** do nhà cung cấp áp dụng. Chỉ dùng uptime monitor bên ngoài nếu điều khoản host cho phép.

### Website "Now Playing" (Hiển thị bài đang phát theo thời gian thực)

Website chỉ hiển thị thông tin trực tiếp (tên bài, nghệ sĩ, ảnh bìa, nguồn nhạc, trạng thái phát/tạm dừng/tắt mic, thanh thời gian, nút mở bài gốc và hàng đợi) — âm thanh vẫn do bot phát trong kênh thoại Discord. Dữ liệu gắn trực tiếp vào sự kiện của `PlayerManager` (`trackStart`, `playerPause`, `playerResume`, `seek`, `queueAdd`, `queueRemove`, `queueEnd`, `playerStop`, `playerDestroy`), hoàn toàn độc lập với lệnh slash người dùng gọi.

1. **Cách 1 — Mở trực tiếp từ cổng web của bot (VPS / Render / Railway / Cloudflare Tunnel):**
   - Mở thẳng `http://<ip-hoac-domain>:<PORT>/` trên trình duyệt. Trình duyệt tự kết nối SSE (`/api/now-playing/events`) và cập nhật tức thì mà không cần tải lại trang.
2. **Cách 2 — Khi bot chạy trên `botkeep.cloud` Free (không có domain web công khai):**
   - Đăng nhập `dash.cloudflare.com` → Workers & Pages. **Bản hiện tại gồm `worker.js` + module `dashboard.js`**, nên triển khai từ repo qua Wrangler/Git integration (xem `docs/CLOUDFLARE-DASHBOARD.md`); không dán riêng `worker.js` vào editor. Web Worker có thể phục vụ HTTP khi bot ngủ, nhưng voice vẫn phụ thuộc host bot.
   - Trong phần **Settings -> Variables and Secrets** của Worker, thêm Secret `NOW_PLAYING_PUSH_SECRET` (một chuỗi mật khẩu tự đặt). *(Tùy chọn: gắn thêm KV Namespace tên `NOW_PLAYING_KV` để đồng bộ toàn cầu bền vững hơn).*
   - Trên panel `botkeep.cloud` của bot, thêm 2 biến môi trường:
     - `NOW_PLAYING_PUSH_URL=https://<ten-worker>.workers.dev/api/now-playing`
     - `NOW_PLAYING_PUSH_SECRET=<mật-khẩu-đã-đặt>`
   - Mở `https://<ten-worker>.workers.dev/` là có ngay Website Now Playing trực tuyến (hoặc đưa `web/index.html` lên GitHub Pages kèm tham số `?api=https://<ten-worker>.workers.dev`).
3. **Lưu ý giới hạn của Hosting miễn phí:**
   - Các dịch vụ web miễn phí dạng container (như Render Free, Glitch...) thường **cho tiến trình ngủ (spin-down) sau ~15 phút không có truy cập HTTP**, làm ngắt kết nối Discord Voice; hoặc giới hạn tổng số giờ chạy mỗi tháng.
   - `botkeep.cloud` Free là host chuyên treo bot nhưng có thể bị giới hạn định kỳ/bảo trì cụm máy chủ hoặc không mở cổng HTTP ra internet (khắc phục bằng Cách 2 qua Cloudflare Worker ở trên).

Docker (tùy chọn):
```sh
docker build -t zi-light .
docker run --env-file .env --memory=256m --restart=unless-stopped -p 3000:3000 zi-light
```

Docker memory limit là giới hạn cứng, có thể OOM kill; không phải lời cam kết bot chạy vừa 256 MB.

## 6. Kiểm thử và đo RAM

```sh
npm test
npm run check
```

Đã chạy bộ unit/integration mock **155/155 trên Node 22.12.0** và kiểm tra cú pháp. Test dashboard dùng Discord/DB mô phỏng, không sử dụng token thật. **Chưa đăng nhập Discord, PostgreSQL thật, Render hoặc thử phát voice thực tế** trong sandbox; cần kiểm tra sau deploy. Không giả lập kết quả benchmark.

Kiểm thử trước khi đưa vào chạy dài hạn:
- /play bằng tên bài và link, pause/resume/skip, queue/stop.
- Bot thiếu quyền, người dùng khác voice, playlist và nguồn hỏng.
- Mọi người rời voice, hết hàng đợi, shutdown/restart.
- Đo idle, search, phát nhạc và chuyển bài qua panel/cgroup hoặc `docker stats`; theo dõi ít nhất 24 giờ. `/ping` chỉ đo RSS Node, không bao gồm FFmpeg.
- Test lại khi nguồn YouTube chặn IP/đòi đăng nhập. Không có bảo đảm nguồn nhạc hoạt động mãi; bot không vượt cơ chế chặn. Chỉ phát nội dung bạn có quyền sử dụng.

## 7. Bảo mật

Không commit `.env`, token hoặc private SSH key. Dự án không chứa deploy key đã tạo ở bước trước. Không đưa private key vào ZIP hoặc Docker image. Nếu token bị lộ, reset ngay. Chỉ public key mới được nhập vào GitHub Deploy keys; deploy read-only là đủ cho pull code.

## Cấu trúc

```
index.js                 Discord client, player, khung điều khiển tương tác, HTTP + SSE, graceful shutdown
src/commands.js          Slash command schema thật, 48 slash + 3 context và /help
src/playerGui.js         Khung Music Player tương tác kiểu Ziji V10 (Components V2, nút bấm, menu, modal, Embeds)
src/nowPlayingHub.js     Trung tâm Website "Now Playing" (API JSON + SSE thời gian thực + đẩy sang Worker ngoài)
src/voiceGuard.js        Phát hiện bị tắt mic (Server Mute / Stage) & bị kick khỏi phòng thoại
src/audioEnhancer.js     Tối ưu âm thanh HD 24-bit/48kHz + Opus Music
src/lyrics.js            Tìm lời bài hát LRCLIB / Lyrics.ovh
src/access.js            Kiểm tra quyền điều khiển theo người yêu cầu bài + chủ bot
src/policy.js            Kiểm tra đầu vào, giải mã link YouTube / Spotify / SoundCloud
web/index.html           Giao diện Website "Now Playing" độc lập (chạy trực tiếp hoặc trên GitHub Pages)
cloudflare-worker/       Worker miễn phí nhận trạng thái đẩy từ botkeep.cloud & hiển thị Website
scripts/register.js      Đăng ký lệnh thủ công
dashboard/               Dashboard riêng (HTML/CSS/JS), không sửa trang chủ
src/dashboard.js          OAuth2 + API/dashboard bảo vệ quyền theo guild
src/guildSettings.js      PostgreSQL settings/cache TTL và audit log
db/001_dashboard.sql      Migration PostgreSQL dashboard
render.yaml               Blueprint Render Web Service + /health
test/*.test.js           Bộ unit & integration tests
.env.example             Cấu hình mẫu không chứa bí mật
Dockerfile               Image Node 22
package-lock.json        Dependency lock
```
