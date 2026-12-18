import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MessageFlags } from 'discord.js';
import { PLAYER_ICON_NAMES, setPlayerIconIds } from '../src/playerIcons.js';
import {
 buildAddSongModal,
 buildEndedPayload,
 buildIdle247Payload,
 buildNowPlayingEmbed,
 buildPlayerPayload,
 buildQueueEmbed,
 buildVolumeModal,
 formatDuration,
 IDLE_PANEL_AUTO_DELETE_MS,
 renderSyncedProgress,
 safeHttpUrl,
} from '../src/playerGui.js';

const sampleTrack = {
 title: 'Night Lights @everyone',
 url: 'https://soundcloud.com/miraie/night-lights',
 duration: 236000,
 thumbnail: 'https://i1.sndcdn.com/artworks-abc-large.jpg',
 requestedBy: '123456789012345678',
 source: 'soundcloud',
 metadata: { author: 'Miraie' },
};

const samplePlayer = {
 isPaused: false,
 volume: 80,
 loop: () => 'off',
 queue: { currentTrack: sampleTrack },
 currentTrack: sampleTrack,
 previousTrack: null,
 upcomingTracks: [
  { title: 'Lost Sky', duration: 210000, requestedBy: '123456789012345678' },
 ],
 userdata: { ownerId: '123456789012345678', voiceChannelId: '987654321098765432' },
 getTime: () => ({ current: 42000, total: 236000 }),
 getProgressBar: () => '0:42 ▬▬▬▬🔘▬▬▬▬▬▬▬▬▬▬▬ 3:56',
};

test('buildPlayerPayload generates valid Components V2 container with artwork, live timestamp, and controls', () => {
 const payload = buildPlayerPayload(samplePlayer);
 assert.equal(payload.flags, MessageFlags.IsComponentsV2);
 assert.equal(payload.components.length, 1);
 const json = payload.components[0].toJSON();
 assert.equal(json.type, 17);
 assert.equal(json.accent_color, 0x7c4dff);
 const raw = JSON.stringify(json);
 assert.ok(raw.includes('-t500x500.jpg'), 'upgrades SoundCloud artwork resolution');
 assert.ok(!raw.includes('@everyone'), 'strips mention tokens from title');
 assert.ok(raw.includes('0:42 ▬▬▬🔘▬▬▬▬▬▬▬▬▬▬▬▬ 3:56'));
 assert.ok(/<t:\d+:R>/.test(raw), 'includes Discord live relative end timestamp while playing');
 assert.ok(raw.includes('player_menu'));
 assert.ok(raw.includes('player_pause'));
 const rows = json.components.filter(c => c.type === 1);
 assert.equal(rows.length, 3, 'hai hàng nút và một menu khám phá');
 assert.deepEqual(rows[0].components.map(b => b.custom_id), ['player_prev', 'player_pause', 'player_skip', 'player_stop']);
 assert.deepEqual(rows[1].components.map(b => b.custom_id), ['player_open_add', 'player_open_volume', 'player_view_queue', 'player_refresh']);
 assert.equal(rows[0].components[0].disabled, true, 'không có bài trước thì khóa nút');
 assert.equal(rows[0].components[1].label, '❚❚  Tạm dừng');
 assert.ok(rows.slice(0, 2).every(r => r.components.every(b => !b.emoji)), 'không có emoji màu xanh trong các nút Discord mobile');
 assert.equal(rows[0].components[3].style, 4, 'dừng nhạc là nút cảnh báo');

 const pausedJson = buildPlayerPayload(samplePlayer, { paused: true }).components[0].toJSON();
 const pausedRaw = JSON.stringify(pausedJson);
 assert.equal(pausedJson.components.find(c => c.type === 1).components[1].label, '▷  Tiếp tục');
 assert.ok(!/<t:\d+:R>/.test(pausedRaw), 'hides live countdown when paused');
});

test('Discord buttons display custom application artwork after icons are uploaded', () => {
 const ids = Object.fromEntries(Object.keys(PLAYER_ICON_NAMES).map((key, idx) => [key, String(123456789012345670n + BigInt(idx))]));
 try {
  setPlayerIconIds(ids);
  const container = buildPlayerPayload(samplePlayer).components[0].toJSON();
  const rows = container.components.filter(c => c.type === 1);
  assert.equal(rows[0].components[1].emoji.id, ids.pause);
  assert.equal(rows[0].components[1].label, 'Tạm dừng');
  assert.equal(rows[1].components[0].emoji.id, ids.add);
  assert.equal(rows[1].components[3].emoji.id, ids.refresh);
  assert.ok(JSON.stringify(container).includes(`<:bd_music_v1:${ids.music}>`), 'khung nhạc có logo riêng');
  assert.ok(JSON.stringify(container).includes(`<:bd_volume_v1:${ids.volume}>`), 'thông số dùng icon riêng');
  const paused = buildPlayerPayload(samplePlayer, { paused: true }).components[0].toJSON();
  assert.equal(paused.components.find(c => c.type === 1).components[1].emoji.id, ids.resume);
  const idle = buildIdle247Payload(samplePlayer).components[0].toJSON();
  const idleButtons = idle.components.find(c => c.type === 1).components;
  assert.equal(idleButtons[0].emoji.id, ids.add);
  assert.equal(idleButtons[1].emoji.id, ids.leave);
 } finally { setPlayerIconIds(); }
});

test('buildPlayerPayload handles missing URL/thumbnail and paused state gracefully', () => {
 const minimalPlayer = {
  isPaused: true,
  volume: 50,
  loop: () => 'track',
  queue: { currentTrack: { title: 'Test', url: 'javascript:alert(1)', thumbnail: 'invalid', duration: 0 } },
  previousTrack: sampleTrack,
  upcomingTracks: [],
  userdata: {},
 };
 const json = buildPlayerPayload(minimalPlayer).components[0].toJSON();
 assert.equal(json.accent_color, 0xfee75c);
 assert.ok(!JSON.stringify(json).includes('javascript:'));
});

test('buildEndedPayload, modal, and embeds serialize cleanly', () => {
 assert.equal(IDLE_PANEL_AUTO_DELETE_MS, 270000);
 const ended = buildEndedPayload('Đã dừng.');
 assert.equal(ended.flags, MessageFlags.IsComponentsV2);
 assert.equal(ended.components[0].toJSON().type, 17);
 assert.ok(/<t:\d+:R>/.test(JSON.stringify(ended.components[0].toJSON())));

 const idle247 = buildIdle247Payload(samplePlayer, 'Đang treo 24/7.');
 assert.equal(idle247.flags, MessageFlags.IsComponentsV2);
 const idleRaw = JSON.stringify(idle247.components[0].toJSON());
 assert.ok(idleRaw.includes('player_open_add'));
 assert.ok(idleRaw.includes('player_leave'));
 assert.ok(!idle247.components[0].toJSON().components.find(c => c.type === 1).components.some(b => b.emoji), 'nút bảng chờ 24/7 cũng không dùng emoji màu');
 assert.ok(/<t:\d+:R>/.test(idleRaw));

 const modal = buildAddSongModal().toJSON();
 assert.equal(modal.custom_id, 'player_add_modal');

 const volModal = buildVolumeModal(165).toJSON();
 assert.equal(volModal.custom_id, 'player_volume_modal');
 assert.equal(volModal.components[0].components[0].value, '165');

 const boostedRaw = JSON.stringify(buildPlayerPayload(samplePlayer, { volume: 200, soundPreset: 'bass' }).components[0].toJSON());
 assert.ok(boostedRaw.includes('🔊 **200%**'), 'renders 200% volume on player panel');
 assert.ok(boostedRaw.includes('custom_volume'), 'includes custom volume option in player menu');
 assert.ok(boostedRaw.includes('preset_bass'), 'includes direct sound preset options in player menu');

 const botUser = { username: 'Bắt_Don', displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png' };
 const qEmbed = buildQueueEmbed(samplePlayer, botUser).toJSON();
 const npEmbed = buildNowPlayingEmbed(samplePlayer, botUser).toJSON();
 assert.ok(qEmbed.description.includes('Lost Sky'));
 assert.ok(npEmbed.title.includes('Night Lights'));
 assert.equal(formatDuration(236000), '3:56');
 assert.equal(safeHttpUrl('ftp://bad'), null);
});

test('renderSyncedProgress never lets current exceed total (fixes 5:40 / 4:21 desync)', () => {
 const trailing = renderSyncedProgress(
  { getTime: () => ({ current: 263000, total: 261000 }) },
  { duration: 261000 },
  false,
 );
 assert.equal(trailing.barText, '4:21 ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬🔘 4:21');

 const trackObj = { duration: 261000 };
 const longerStream = renderSyncedProgress(
  { getTime: () => ({ current: 340000, total: 261000 }) },
  trackObj,
  false,
 );
 assert.equal(longerStream.barText, '5:40 ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬🔘 5:40');
 assert.equal(trackObj.duration, 340000);
});
