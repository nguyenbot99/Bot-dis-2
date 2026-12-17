// ZiPlayer 1.0.4 tự dọn luồng sau 5 phút tính từ lần getStream(), kể cả
// luồng vẫn đang phát: lastAccessed không cập nhật theo các gói âm thanh.
// Bài nhạc hỗ trợ tối đa 180 phút; nới TTL lên 4 giờ để không cắt bài giữa chừng.
// Giới hạn số luồng vẫn là maxStreamStore: 1; luồng đóng tự nhiên được giải phóng ngay.
export const ACTIVE_STREAM_TIMEOUT_MS = 4 * 60 * 60 * 1000;

export function configureStreamLifetime(player) {
 const manager = player?.runtimeGraph?.streamManager ?? player?.streamManager;
 if (!manager?.options || typeof manager.options !== 'object') return false;
 manager.options.streamTimeout = Math.max(Number(manager.options.streamTimeout) || 0, ACTIVE_STREAM_TIMEOUT_MS);
 return true;
}
