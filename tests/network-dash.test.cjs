// XHR-fetched DASH tracks (reels, stories, highlights): capture once, pair audio with video.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const root = path.join(__dirname, '..');
const worker = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
function section(source, first, after) {
  const start = source.indexOf(first), end = source.indexOf(after, start + first.length);
  assert.ok(start >= 0 && end > start, first);
  return source.slice(start, end);
}
function load() {
  const ctx = vm.createContext({ URL, atob, videoGroupKey: (i) => i.group ?? i.id });
  vm.runInContext(section(worker, '  var lastEfgUrl', '  function fbAssetKeys('), ctx);
  vm.runInContext(section(worker, '  var networkTracksSeen', '  chrome.webRequest.onBeforeRequest.addListener('), ctx);
  return ctx;
}
const v = (id, extra = {}) => ({ id, url: `https://x.fbcdn.net/${id}.mp4`, kind: 'video', dash: true, group: 'vid:1', ...extra });
const a = (id, extra = {}) => ({ ...v(id, extra), kind: 'audio' });
const pairs = (out) => JSON.stringify(out.map((i) => [i.id, i.audioUrl ?? null]));

// Live capture 2026-11-29: video and audio of one story arrived together; the old
// read-the-library pairing saw neither and stored a silent "Video" card.
test('video then audio, before any storage write, pairs synchronously', () => {
  const { pairNetworkDash } = load();
  assert.equal(pairs(pairNetworkDash(1, v('v1080'))), pairs([v('v1080')]));
  assert.equal(pairs(pairNetworkDash(1, a('aac'))), pairs([a('aac'), v('v1080', { audioUrl: 'https://x.fbcdn.net/aac.mp4' })]));
});
test('audio then video pairs the video with that audio', () => {
  const { pairNetworkDash } = load();
  pairNetworkDash(1, a('aac'));
  assert.equal(pairNetworkDash(1, v('v720'))[0].audioUrl, 'https://x.fbcdn.net/aac.mp4');
});
test('tracks of another video, another tab, without a video key or non-DASH stay alone', () => {
  const { pairNetworkDash } = load();
  pairNetworkDash(1, a('aac'));
  assert.equal(pairNetworkDash(1, v('o', { group: 'vid:2' }))[0].audioUrl, undefined);
  assert.equal(pairNetworkDash(2, v('t'))[0].audioUrl, undefined);
  assert.equal(pairNetworkDash(1, v('solo', { group: undefined }))[0].audioUrl, undefined);
  assert.equal(pairNetworkDash(1, v('p', { dash: false }))[0].audioUrl, undefined);
});
test('pairing memory stays bounded', () => {
  const ctx = load();
  for (let i = 0; i < 1000; i++) ctx.pairNetworkDash(1, v(`v${i}`, { group: `vid:${i}` }));
  assert.ok(ctx.networkDashGroups.size <= ctx.NETWORK_DASH_GROUPS_MAX);
});
test('each widened track is written once per tab, with a bounded memory', () => {
  const ctx = load();
  assert.equal(ctx.firstNetworkTrack(1, 'u'), true);
  assert.equal(ctx.firstNetworkTrack(1, 'u'), false);
  assert.equal(ctx.firstNetworkTrack(2, 'u'), true);
  for (let i = 0; i < 700; i++) ctx.firstNetworkTrack(3, `n${i}`);
  assert.ok(ctx.networkTracksSeen.size <= ctx.NETWORK_TRACKS_SEEN_MAX);
});

const efgUrl = (tag) => `https://x.fbcdn.net/v.mp4?efg=${Buffer.from(JSON.stringify({ vencode_tag: tag, video_id: 1 })).toString('base64url')}`;
test('network DASH only associates tracks the MP4 remuxer accepts', () => {
  const { pairNetworkDash } = load();
  pairNetworkDash(1, a('opus', { url: efgUrl('dash_opus_128k') }));
  assert.equal(pairNetworkDash(1, v('mp4'))[0].audioUrl, undefined);
  assert.equal(pairNetworkDash(1, a('aac'))[1].audioUrl, a('aac').url);
  assert.equal(pairNetworkDash(1, v('webm', { url: `${v('webm').url}?mime=video%2Fwebm` }))[0].audioUrl, undefined);
});
test('clearing a tab releases its seen tracks and pending pairs only', () => {
  const { firstNetworkTrack, pairNetworkDash, forgetNetworkCaptureMemory } = load();
  for (const tab of [1, 10]) {
    firstNetworkTrack(tab, a('aac').url);
    pairNetworkDash(tab, a('aac'));
  }
  forgetNetworkCaptureMemory(1);
  assert.equal(firstNetworkTrack(1, a('aac').url), true);
  assert.equal(firstNetworkTrack(10, a('aac').url), false);
  assert.equal(pairNetworkDash(1, v('mp4'))[0].audioUrl, undefined);
  assert.equal(pairNetworkDash(10, v('mp4'))[0].audioUrl, a('aac').url);
});
for (const [name, file] of [['worker', 'service-worker.js'], ['panel', 'sidepanel/sidepanel.js']]) {
  test(`${name} reads the resolution of every observed vencode_tag form`, () => {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    const ctx = vm.createContext({ URL, atob });
    vm.runInContext(section(src, '  var lastEfgUrl', '  function fbAssetKeys(') + section(src, '  function resolutionOf(', '  function videoGroupKey('), ctx);
    const label = (tag) => ctx.resolutionOf({ url: efgUrl(tag) }).label;
    assert.equal(label('dash_vp9-basic-gen2_1080p'), '1080p');
    assert.equal(label('xpv_progressive.FACEBOOK..C3.720.dash_main'), '720p');
    assert.equal(label('dash_r2av1-r1gen2vp9_q90'), 'Video');
    assert.equal(label('dash_baseline_3_v1'), 'Video');
  });
}
