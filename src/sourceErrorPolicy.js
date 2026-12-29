export function makeYouTubeSourceError(status) {
 const code = Number(status);
 const e = new Error(code === 429
  ? 'Video YouTube đang giới hạn lượt truy cập (HTTP 429). Hãy thử lại sau; bot không đổi sang bài/nguồn khác.'
  : 'Video YouTube bị nguồn từ chối truy cập (HTTP 403). Hãy thử bài công khai khác; bot không dùng cookie hay proxy.');
 e.status = code;
 e.isPolicyBlock = true;
 return e;
}

// Không tự nhảy bài tiếp theo khi nguồn YouTube từ chối / mất luồng: người dùng
// phải tự quyết định có muốn phát bài khác. Không tự map sang SoundCloud.
export function describeYouTubeFailure(error, track) {
 const url = String(track?.url ?? '');
 const isYouTube = track?.source === 'youtube' || /^https:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\//i.test(url);
 if (!isYouTube) return null;
 const code = Number(error?.status ?? error?.cause?.status);
 if (code === 429) return 'YouTube đang giới hạn lượt truy cập (HTTP 429); bot đã dừng bài và không tự chuyển sang bài khác.';
 if (code === 403) return 'YouTube từ chối phát bài này (HTTP 403); bot đã dừng bài và không tự chuyển sang bài khác.';
 return 'YouTube không phát được bài này; bot đã dừng bài và không tự chuyển sang bài khác. Hãy tự chọn bài khác nếu muốn.';
}
