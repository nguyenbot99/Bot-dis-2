import { Readable } from 'node:stream';
import { makeYouTubeSourceError } from './sourceErrorPolicy.js';
import {
 cleanYouTubeMetadata,
 ensureYouTubeVisitorSession,
 extractYouTubePlaylistId,
 extractYouTubeVideoId,
 resolveSingleYouTubeMeta,
 resolveYouTubeCollection,
} from './policy.js';

const CHROME_UA =
 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';
const VISIONOS_UA =
 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';

const YT_SEARCH_FIELD_MASK = [
 'contents.twoColumnSearchResultsRenderer.primaryContents.sectionListRenderer.contents.itemSectionRenderer.contents.videoRenderer.videoId',
 'contents.twoColumnSearchResultsRenderer.primaryContents.sectionListRenderer.contents.itemSectionRenderer.contents.videoRenderer.title',
 'contents.twoColumnSearchResultsRenderer.primaryContents.sectionListRenderer.contents.itemSectionRenderer.contents.videoRenderer.ownerText',
 'contents.twoColumnSearchResultsRenderer.primaryContents.sectionListRenderer.contents.itemSectionRenderer.contents.videoRenderer.lengthText',
].join(',');

const UNPLAYABLE_TITLE_RE = /^(?:\[(?:deleted|private)\s+video\]|deleted\s+video|private\s+video|video\s+đã\s+bị\s+xóa|video\s+riêng\s+tư)$/i;

function readYtRunsText(node) {
 if (!node) return '';
 if (typeof node.simpleText === 'string') return node.simpleText.trim();
 if (Array.isArray(node.runs)) return node.runs.map(r => r?.text ?? '').join('').trim();
 return '';
}

function parseClockDurationMs(raw) {
 const txt = String(raw ?? '').trim();
 if (!/^\d{1,2}(?::\d{2}){1,2}$/.test(txt)) return 0;
 const parts = txt.split(':').map(Number);
 if (parts.some(n => !Number.isFinite(n) || n < 0)) return 0;
 return parts.reduce((acc, cur) => acc * 60 + cur, 0) * 1000;
}

function resolveHlsUri(rawUri, baseUrl) {
 const trimmed = String(rawUri ?? '').trim();
 if (!trimmed) return null;
 try {
  const u = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
  return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
 } catch {
  return null;
 }
}

// Chọn luồng âm thanh chất lượng cao nhất trong HLS Master Playlist của YouTube (ưu tiên itag/234 AAC 128-160k -> itag/233 -> TYPE=AUDIO bất kỳ).
export function parseYouTubeHlsMasterAudioUrl(masterText, masterUrl = '') {
 if (typeof masterText !== 'string' || !masterText.includes('#EXTM3U')) return null;
 const lines = masterText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
 const audioCandidates = [];

 for (const line of lines) {
  if (!line.startsWith('#EXT-X-MEDIA:')) continue;
  if (!/TYPE=AUDIO\b/i.test(line)) continue;
  const uriMatch = line.match(/URI="([^"]+)"/i);
  const resolved = uriMatch?.[1] ? resolveHlsUri(uriMatch[1], masterUrl) : null;
  if (!resolved) continue;
  const groupMatch = line.match(/GROUP-ID="([^"]+)"/i);
  const groupId = groupMatch?.[1] ?? '';
  let score = 10;
  if (groupId === '234' || /\/itag\/(?:234|140|141)\b/.test(resolved)) score = 100;
  else if (groupId === '233' || /\/itag\/(?:233|139)\b/.test(resolved)) score = 50;
  if (/DEFAULT=YES/i.test(line)) score += 5;
  audioCandidates.push({ url: resolved, score });
 }

 if (audioCandidates.length > 0) {
  audioCandidates.sort((a, b) => b.score - a.score);
  return audioCandidates[0].url;
 }

 // Dự phòng nếu playlist master trỏ thẳng tới danh sách phân đoạn hoặc stream đơn.
 for (const line of lines) {
  if (!line.startsWith('#')) {
   const resolved = resolveHlsUri(line, masterUrl);
   if (resolved) return resolved;
  }
 }
 return null;
}

// Giải mã danh sách phân đoạn VOD (#EXTINF + URL + #EXT-X-MAP tùy chọn) để phát trực tiếp & tua tức thì đến đúng mili-giây.
export function parseYouTubeHlsMediaPlaylist(mediaText, mediaUrl = '') {
 if (typeof mediaText !== 'string' || !mediaText.includes('#EXTM3U')) return null;
 const lines = mediaText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

 let initUrl = null;
 const segments = [];
 let pendingDurMs = 5000;
 let cursorMs = 0;

 for (const line of lines) {
  if (line.startsWith('#EXT-X-MAP:')) {
   const m = line.match(/URI="([^"]+)"/i);
   if (m?.[1]) initUrl = resolveHlsUri(m[1], mediaUrl);
   continue;
  }
  if (line.startsWith('#EXTINF:')) {
   const rawSec = Number.parseFloat(line.slice(8).split(',')[0]);
   pendingDurMs = Number.isFinite(rawSec) && rawSec > 0 ? Math.round(rawSec * 1000) : 5000;
   continue;
  }
  if (!line.startsWith('#')) {
   const segUrl = resolveHlsUri(line, mediaUrl);
   if (segUrl) {
    segments.push({
     url: segUrl,
     durationMs: pendingDurMs,
     startMs: cursorMs,
    });
    cursorMs += pendingDurMs;
   }
   pendingDurMs = 5000;
  }
 }

 if (!segments.length) return null;
 return {
  initUrl,
  segments,
  totalDurationMs: cursorMs,
 };
}

export function findHlsSegmentStartIndex(segments, seekMs = 0) {
 const target = Math.max(0, Math.floor(Number(seekMs) || 0));
 if (!Array.isArray(segments) || !segments.length || target <= 0) return 0;
 for (let i = 0; i < segments.length; i++) {
  const seg = segments[i];
  if (seg.startMs + seg.durationMs > target) return i;
 }
 return Math.max(0, segments.length - 1);
}

// Tìm kiếm trực tiếp trên YouTube qua JSON FieldMask siêu nhẹ (~18 KB, 0 MB JSDOM) khi gõ tiền tố "yt: <tên bài>".
export async function searchYouTubeVideos(query, { limit = 10, fetchImpl = fetch, signal } = {}) {
 const cleanQ = String(query ?? '').replace(/^(?:yt|youtube):\s*/i, '').trim();
 if (!cleanQ) return [];

 const session = await ensureYouTubeVisitorSession({ fetchImpl });
 const reqSignal = signal
  ? AbortSignal.any([signal, AbortSignal.timeout(8000)])
  : AbortSignal.timeout(8000);

 const headers = {
  'Content-Type': 'application/json',
  'User-Agent': CHROME_UA,
  'X-Goog-FieldMask': YT_SEARCH_FIELD_MASK,
  'X-Youtube-Client-Name': '1',
  'X-Youtube-Client-Version': session.webClientVersion || '2.20261030.02.00',
 };
 if (session.visitorData) headers['X-Goog-Visitor-Id'] = session.visitorData;

 const res = await fetchImpl('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
  method: 'POST',
  signal: reqSignal,
  headers,
  body: JSON.stringify({
   context: {
    client: {
     clientName: 'WEB',
     clientVersion: session.webClientVersion || '2.20261030.02.00',
     ...(session.visitorData ? { visitorData: session.visitorData } : {}),
     hl: 'vi',
     gl: 'VN',
    },
   },
   query: cleanQ,
  }),
 });
 if (!res?.ok) return [];
 const data = await res.json();
 const sections =
  data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents ?? [];

 const out = [];
 const seen = new Set();
 for (const sec of sections) {
  const items = sec?.itemSectionRenderer?.contents ?? [];
  for (const entry of items) {
   const vr = entry?.videoRenderer;
   const vid = String(vr?.videoId ?? '').trim();
   if (!vid || seen.has(vid) || !/^[A-Za-z0-9_-]{3,20}$/.test(vid)) continue;
   const rawTitle = readYtRunsText(vr.title);
   if (!rawTitle || UNPLAYABLE_TITLE_RE.test(rawTitle)) continue;
   const durTxt = readYtRunsText(vr.lengthText);
   // Bỏ qua livestream (không có lengthText cố định) hoặc video dài trên 180 phút.
   if (!durTxt) continue;
   const durationMs = parseClockDurationMs(durTxt);
   if (durationMs <= 0 || durationMs > 10_800_000) continue;

   const rawAuthor = readYtRunsText(vr.ownerText);
   const cleaned = cleanYouTubeMetadata(rawTitle, rawAuthor);
   seen.add(vid);
   out.push({
    videoId: vid,
    url: `https://www.youtube.com/watch?v=${vid}`,
    title: rawTitle,
    cleanTitle: cleaned.title || rawTitle,
    artist: cleaned.artist || rawAuthor.replace(/\s*-\s*Topic$/i, '').trim() || 'YouTube',
    durationMs,
    thumbnail: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
   });
   if (out.length >= limit) return out;
  }
 }
 return out;
}

function createPolicyBlockError(message) {
 const err = new Error(message);
 err.isPolicyBlock = true;
 return err;
}

export function createNativeYouTubePlugin({
 ffmpegPath: _ffmpegPath = 'ffmpeg',
 onTrackMetaSynced = null,
 fetchImpl = fetch,
} = {}) {
 async function fetchBufferWithRetry(url, { signal, ua = VISIONOS_UA, maxAttempts = 3 } = {}) {
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
   if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
   try {
    const reqSignal = signal
     ? AbortSignal.any([signal, AbortSignal.timeout(10_000)])
     : AbortSignal.timeout(10_000);
    const res = await fetchImpl(url, {
     signal: reqSignal,
     headers: {
      'Accept': '*/*',
      'User-Agent': ua,
      'Origin': 'https://www.youtube.com',
      'Referer': 'https://www.youtube.com/',
     },
    });
    if (res.status === 403 || res.status === 429) throw makeYouTubeSourceError(res.status);
    if (!res.ok) throw new Error(`Video YouTube không tải được (HTTP ${res.status}).`);
    return Buffer.from(await res.arrayBuffer());
   } catch (err) {
    lastErr = err;
    if (signal?.aborted || err?.status === 403 || err?.status === 429 || attempt >= maxAttempts) {
     throw err;
    }
    await new Promise(r => setTimeout(r, 220 * attempt));
   }
  }
  throw lastErr ?? new Error('Không thể tải phân đoạn âm thanh YouTube.');
 }

 async function resolveVisionOsHlsPlan(videoId, { signal } = {}) {
  const session = await ensureYouTubeVisitorSession({ fetchImpl });

  const reqSignal = signal
   ? AbortSignal.any([signal, AbortSignal.timeout(9000)])
   : AbortSignal.timeout(9000);

  const headers = {
   'Content-Type': 'application/json',
   'Origin': 'https://www.youtube.com',
   'Referer': 'https://www.youtube.com/',
   'User-Agent': VISIONOS_UA,
   'X-Youtube-Client-Name': '101',
   'X-Youtube-Client-Version': '1.02',
  };
  if (session.visitorData) headers['X-Goog-Visitor-Id'] = session.visitorData;

  const res = await fetchImpl('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
   method: 'POST',
   signal: reqSignal,
   headers,
   body: JSON.stringify({
    videoId,
    context: {
     client: {
      clientName: 'VISIONOS',
      clientVersion: '1.02',
      deviceMake: 'Apple',
      deviceModel: 'RealityDevice17,1',
      osName: 'visionOS',
      osVersion: '26.5.23O471',
      ...(session.visitorData ? { visitorData: session.visitorData } : {}),
      hl: 'vi',
      gl: 'VN',
     },
    },
    contentCheckOk: true,
    racyCheckOk: true,
   }),
  });
  if (res.status === 403 || res.status === 429) throw makeYouTubeSourceError(res.status);
  if (!res.ok) throw new Error(`Video YouTube không tải được (HTTP ${res.status}).`);
  const playerData = await res.json();
  const status = playerData?.playabilityStatus?.status;
  const reason = playerData?.playabilityStatus?.reason || status || 'UNPLAYABLE';

  const vd = playerData?.videoDetails ?? {};
  if (vd.isLiveContent || vd.isLive) {
   throw createPolicyBlockError('Chỉ nhận bài tối đa 180 phút, không nhận phát trực tiếp (livestream).');
  }
  const lenMs = (Number(vd.lengthSeconds) || 0) * 1000;
  if (lenMs > 10_800_000) {
   throw createPolicyBlockError('Chỉ nhận bài tối đa 180 phút, không nhận phát trực tiếp (livestream).');
  }

  const hlsManifestUrl = playerData?.streamingData?.hlsManifestUrl;
  if (status !== 'OK' || !hlsManifestUrl) {
   const err = new Error(`Video YouTube không phát được (${String(reason).slice(0, 120)}). Bot không tự đổi bài/nguồn khi YouTube từ chối.`);
   err.playabilityStatus = status;
   throw err;
  }

  const masterBuf = await fetchBufferWithRetry(hlsManifestUrl, { signal, maxAttempts: 2 });
  const audioMediaUrl = parseYouTubeHlsMasterAudioUrl(masterBuf.toString('utf8'), hlsManifestUrl);
  if (!audioMediaUrl) throw new Error('Không tìm thấy kênh âm thanh trong HLS Manifest.');

  const mediaBuf = await fetchBufferWithRetry(audioMediaUrl, { signal, maxAttempts: 2 });
  const parsedMedia = parseYouTubeHlsMediaPlaylist(mediaBuf.toString('utf8'), audioMediaUrl);
  if (!parsedMedia?.segments?.length) {
   throw new Error('Danh sách phân đoạn HLS YouTube trống.');
  }

  return {
   lenMs: lenMs || parsedMedia.totalDurationMs,
   initUrl: parsedMedia.initUrl,
   segments: parsedMedia.segments,
  };
 }

 // Tầng 1 (Siêu tốc ~0.3s, 0 MB JSDOM, 0 tiến trình phụ): Phát trực tiếp phân đoạn AAC HLS itag/234 qua Apple visionOS + visitorData!
 async function openVisionOsHlsStream(videoId, { signal, track = null, seekMs = 0 } = {}) {
  // Chỉ yêu cầu nguồn công khai một lần; nếu YouTube từ chối, trả lỗi cho người dùng.
  const plan = await resolveVisionOsHlsPlan(videoId, { signal });

  if (track && plan.lenMs > 0 && (!track.duration || Math.abs(Number(track.duration) - plan.lenMs) > 4000)) {
   track.duration = plan.lenMs;
   onTrackMetaSynced?.(track);
  }

  const clampedSeekMs = Math.max(
   0,
   plan.lenMs > 2000
    ? Math.min(Math.floor(Number(seekMs) || 0), plan.lenMs - 1500)
    : Math.floor(Number(seekMs) || 0),
  );

  let activeSegments = plan.segments;
  let activeInitUrl = plan.initUrl;
  let segCursor = findHlsSegmentStartIndex(activeSegments, clampedSeekMs);
  let initSent = !activeInitUrl;

  // Tải sẵn phân đoạn đầu tiên ngay trong getStream() để xác thực 100% CDN trả HTTP 200 trước khi giao cho AudioPlayer!
  let prefetchedInitBuf = null;
  if (!initSent && activeInitUrl) {
   prefetchedInitBuf = await fetchBufferWithRetry(activeInitUrl, { signal, maxAttempts: 2 });
   initSent = true;
  }
  const firstSeg = activeSegments[segCursor];
  if (!firstSeg) throw new Error('Không tìm thấy phân đoạn bắt đầu hợp lệ.');
  let prefetchedFirstSegBuf = await fetchBufferWithRetry(firstSeg.url, { signal, maxAttempts: 2 });
  segCursor++;

  let pulling = false;
  let closed = false;

  const nodeStream = new Readable({
   highWaterMark: 64 * 1024,
   read() {
    if (pulling || closed) return;
    pulling = true;
    void (async () => {
     try {
      if (prefetchedInitBuf) {
       const b = prefetchedInitBuf;
       prefetchedInitBuf = null;
       if (!this.push(b)) return;
      }
      if (prefetchedFirstSegBuf) {
       const b = prefetchedFirstSegBuf;
       prefetchedFirstSegBuf = null;
       if (!this.push(b)) return;
      }

      while (!closed && !this.destroyed && segCursor < activeSegments.length) {
       if (signal?.aborted) {
        closed = true;
        this.push(null);
        return;
       }
       const seg = activeSegments[segCursor];
       let buf;
       try {
        buf = await fetchBufferWithRetry(seg.url, { signal, maxAttempts: 3 });
       } catch (segErr) {
        throw segErr;
       }

       if (closed || this.destroyed) return;
       segCursor++;
       const keepReading = this.push(buf);
       if (!keepReading) break;
      }

      if (!closed && !this.destroyed && segCursor >= activeSegments.length) {
       closed = true;
       this.push(null);
      }
     } catch (err) {
      if (!closed && !this.destroyed) {
       closed = true;
       this.destroy(err instanceof Error ? err : new Error(String(err)));
      }
     } finally {
      pulling = false;
     }
    })();
   },
   destroy(err, callback) {
    closed = true;
    prefetchedInitBuf = null;
    prefetchedFirstSegBuf = null;
    callback(err);
   },
  });

  if (signal) {
   signal.addEventListener('abort', () => nodeStream.destroy(), { once: true });
  }

  return nodeStream;
 }

 let streamSetupChain = Promise.resolve();
 function withSingleFlightStreamSetup(fn) {
  const next = streamSetupChain.then(fn, fn);
  streamSetupChain = next.then(
   () => undefined,
   () => undefined,
  );
  return next;
 }

 async function openYouTubeAudioStream(videoId, { signal, track = null, seekMs = 0 } = {}) {
  return withSingleFlightStreamSetup(async () => {
   if (signal?.aborted) throw new Error('Đã hủy tải luồng YouTube.');
   return openVisionOsHlsStream(videoId, { signal, track, seekMs });
  });
 }

 function buildYouTubeTrack(item, requestedBy) {
  return {
   id: String(item.videoId),
   title: item.title,
   url: item.url || `https://www.youtube.com/watch?v=${item.videoId}`,
   duration: Number(item.durationMs) || 0,
   thumbnail: item.thumbnail || `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`,
   requestedBy,
   source: 'youtube',
   metadata: {
    author: item.artist || 'YouTube',
    cleanTitle: item.cleanTitle || item.title,
   },
  };
 }

 return {
  name: 'youtube',
  version: '2.1.0',
  priority: 30,

  validate(url) {
   const raw = String(url ?? '').trim();
   if (!raw.startsWith('https://')) return false;
   try {
    return Boolean(extractYouTubeVideoId(raw) || extractYouTubePlaylistId(raw));
   } catch {
    return false;
   }
  },

  canHandle(query) {
   const q = String(query ?? '').trim();
   if (/^(?:yt|youtube):\s*\S+/i.test(q)) return true;
   return this.validate(q);
  },

  async search(query, requestedBy, signal) {
   const trimmed = String(query ?? '').trim();
   if (!trimmed) return { tracks: [] };

   if (/^(?:yt|youtube):\s*/i.test(trimmed)) {
    const items = await searchYouTubeVideos(trimmed, { limit: 10, fetchImpl, signal });
    return { tracks: items.map(it => buildYouTubeTrack(it, requestedBy)) };
   }

   if (!trimmed.startsWith('https://')) {
    return { tracks: [] };
   }

   let playlistId = null;
   let videoId = null;
   let startIndex = null;
   try {
    playlistId = extractYouTubePlaylistId(trimmed);
    videoId = extractYouTubeVideoId(trimmed);
    const u = new URL(trimmed);
    const rawIdx = Number.parseInt(u.searchParams.get('index') ?? '', 10);
    if (Number.isInteger(rawIdx) && rawIdx >= 1) startIndex = rawIdx - 1;
   } catch {
    return { tracks: [] };
   }
   if (!playlistId && !videoId) return { tracks: [] };

   if (playlistId) {
    const col = await resolveYouTubeCollection({ playlistId, videoId, startIndex, fetchImpl });
    if (col?.items?.length) {
     return {
      tracks: col.items.map(it => buildYouTubeTrack(it, requestedBy)),
      playlist: {
       name: col.name,
       url: trimmed,
       thumbnail: col.thumbnail ?? undefined,
      },
     };
    }
   }

   if (!videoId) return { tracks: [] };
   const meta = await resolveSingleYouTubeMeta(videoId, fetchImpl);
   if (!meta || meta.isLive || Number(meta.durationMs) > 10_800_000) return { tracks: [] };
   const cleaned = cleanYouTubeMetadata(meta.rawTitle, meta.rawAuthor);
   const rawTitleClean = String(meta.rawTitle ?? '').replace(/\s+/g, ' ').trim();
   if (!rawTitleClean) return { tracks: [] };

   return {
    tracks: [
     buildYouTubeTrack(
      {
       videoId,
       url: `https://www.youtube.com/watch?v=${videoId}`,
       title: rawTitleClean,
       cleanTitle: cleaned.title || rawTitleClean,
       artist: cleaned.artist || String(meta.rawAuthor ?? '').replace(/\s*-\s*Topic$/i, '').trim() || 'YouTube',
       durationMs: Number(meta.durationMs) || 0,
       thumbnail: meta.thumbnail,
      },
      requestedBy,
     ),
    ],
   };
  },

  async getStream(track, signal) {
   const videoId = extractYouTubeVideoId(String(track?.url ?? '')) || String(track?.id ?? '').trim();
   if (!/^[A-Za-z0-9_-]{3,20}$/.test(videoId)) {
    throw new Error('Mã video YouTube không hợp lệ.');
   }
   const stream = await openYouTubeAudioStream(videoId, { signal, track, seekMs: 0 });
   return {
    stream,
    type: 'arbitrary',
    recreate: positionMs => openYouTubeAudioStream(videoId, { track, seekMs: positionMs }),
    metadata: {
     title: track?.title,
     author: track?.metadata?.author,
    },
   };
  },

  async getRelatedTracks(track, opts = {}) {
   if (String(track?.source ?? '').toLowerCase() !== 'youtube' && !this.validate(track?.url)) {
    return [];
   }
   const videoId = extractYouTubeVideoId(String(track?.url ?? '')) || String(track?.id ?? '').trim();
   if (!/^[A-Za-z0-9_-]{3,20}$/.test(videoId)) return [];

   try {
    const mix = await resolveYouTubeCollection({
     playlistId: `RD${videoId}`,
     videoId,
     fetchImpl,
    });
    if (!mix?.items?.length) return [];
    const wantLimit = opts?.limit || 5;
    const offset = opts?.offset || 0;
    const historyUrls = new Set((opts?.history ?? []).map(h => h?.url).filter(Boolean));
    const historyIds = new Set(
     (opts?.history ?? [])
      .map(h => extractYouTubeVideoId(String(h?.url ?? '')) || h?.id)
      .filter(Boolean),
    );
    historyIds.add(videoId);

    return mix.items
     .filter(
      it =>
       it.videoId &&
       !historyIds.has(it.videoId) &&
       !historyUrls.has(it.url) &&
       it.durationMs > 35_000 &&
       it.durationMs <= 10_800_000,
     )
     .slice(offset, offset + wantLimit)
     .map(it => buildYouTubeTrack(it, 'auto'));
   } catch {
    return [];
   }
  },
 };
}
