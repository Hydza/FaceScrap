// Production identity regression with synthetic DOM, clocks and Chrome evidence.
// The panel learns the old stream through its real selector; download transport
// records the requested target without making any downloads or network requests.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const workerSource = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
const panelSource = fs.readFileSync(path.join(root, 'sidepanel/sidepanel.js'), 'utf8');
function section(source, first, after) {
  const start = source.indexOf(first), end = source.indexOf(after, start + first.length);
  assert.ok(start >= 0 && end > start, first);
  return source.slice(start, end);
}
function fixture() {
  let source = fs.readFileSync(path.join(root, 'tests/playing-detection.test.cjs'), 'utf8');
  source = source.slice(0, source.indexOf('for (const file of'))
    .replace('return { messages, relayed, body, location,', 'return { ctx, messages, relayed, body, location,')
    .replace('ctx.createDownloadOverlay = () => ({ refresh: async () => {}, showResult: noop, dispose: noop });', 'ctx.createDownloadOverlay = ports => { ctx.reviewOverlayPorts = ports; return { refresh: async () => {}, showResult: noop, dispose: noop }; };');
  const ctx = vm.createContext({ require, __dirname: path.join(root, 'tests'), console, URL, URLSearchParams, TextEncoder, atob, btoa });
  vm.runInContext(source + '\nglobalThis.fixture = {harness, Video, bounds};', ctx);
  return ctx.fixture;
}
const results = [];
for (const file of ['content.js', 'content-recovery.js']) {
  test(`${file}: loading keeps one mark, changed blobs and streams get fresh identities`, () => {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    const ctx = vm.createContext({ __esm: spec => () => Object.values(spec)[0]() });
    vm.runInContext(section(source, '  // src/shared/video-mark.ts', '  // src/content/detection-frame.ts'), ctx);
    if (file.includes('recovery')) ctx.init_video_mark();
    const mark = ctx.createVideoMarkFactory('document'), key = {};
    const loading = mark(key, '');
    assert.equal(mark(key, ''), loading);
    assert.equal(mark(key, 'blob:source-A'), loading, 'initial loading adopts its first stream');
    assert.equal(mark(key, ''), loading, 'temporary empty src preserves its stream');
    assert.equal(mark(key, 'blob:source-A'), loading);
    const next = mark(key, 'blob:source-B');
    assert.notEqual(next, loading, 'recycled element must start a new identity');
    assert.equal(mark(key, 'blob:source-B'), next);
    assert.equal(mark(key, ''), next);
    assert.notEqual(mark({}, 'blob:source-B'), next, 'a distinct srcObject/element has a distinct mark');
    const direct = 'https://fixture.fbcdn.net/12345.mp4?bytestart=100&byteend=200';
    assert.equal(mark(key, direct), direct);
    assert.notEqual(mark(key, 'blob:source-B'), next, 'returning to MSE cannot resurrect a prior stream after a direct source');
  });
  test(`${file}: recycled MSE source emits a new playing identity and downloads only the new video`, async () => {
    const f = fixture(), content = f.harness(file), video = content.add(new f.Video(f.bounds(200, 100, 600, 600)));
    video.src = video.currentSrc = 'blob:https://www.facebook.com/source-A';
    video.poster = ''; video.attrs = {};
    await content.detect();
    const initial = content.latest();
    const storedRef = { ids: Array.from(initial.ids), hasVideo: initial.hasVideo, mark: initial.mark, at: initial.detectedAt, coverUrls: Array.from(initial.covers) };
    const initialAt = storedRef.at, markBefore = storedRef.mark;
    let now = initialAt + 1000, recent;
    const settings = { maxItems: 5000, inPageButton: true, directDownload: true, videosOnly: false, minResolution: 0, defaultQuality: 'highest', filenameTemplate: 'review-{id}' };
    class ReviewDate extends Date { static now() { return now; } }
    const base = { URL, URLSearchParams, TextEncoder, atob, btoa, Date: ReviewDate, DEFAULT_SETTINGS: settings };
    const panel = vm.createContext({ ...base, getPlaying: async () => storedRef, getRecent: async () => recent,
      sanitizeBindState: value => value, setTimeout: () => 1, clearTimeout() {}, setPlayingMediaPin: async () => true,
      chrome: { runtime: {} } });
    const mediaModule = section(workerSource, '  // src/shared/media-id.ts', '  // src/shared/playing-clock.ts');
    const clockModule = section(workerSource, '  // src/shared/playing-clock.ts', '  // src/shared/session-write.ts');
    const identityModule = section(panelSource, '  function playingIdentity(', '  var PLAYING_PIN_GROUP_MAX');
    vm.runInContext(mediaModule + clockModule + identityModule + section(panelSource, '  // src/shared/now-playing.ts', '  // src/sidepanel/play-position.ts'), panel);
    const itemA = { ...panel.makeItem('https://fixture.fbcdn.net/12345.mp4', 'video', 'video', 'graphql', initialAt), height: 720 };
    const itemB = { ...panel.makeItem('https://fixture.fbcdn.net/67890.mp4', 'video', 'video', 'graphql', initialAt), height: 1080 };
    const items = [itemA, itemB];
    recent = { tracks: [100, 400, 700].map(offset => ({ url: itemA.url, at: initialAt + offset })) };
    const initialPanel = await panel.selectPlaying(1, items);
    assert.deepEqual(Array.from(initialPanel, item => item.id), [itemA.id]);
    const learned = panel.bindingState(1);
    assert.ok(Array.from(learned.markBind).some(([mark, group]) => mark === markBefore && group === itemA.id), 'the real panel learns the A association');
    const countBefore = content.messages.filter(message => message.type === 'NOW_PLAYING').length;
    video.src = video.currentSrc = 'blob:https://www.facebook.com/source-B';
    now = initialAt + 2000; content.ctx.Date = { now: () => now };
    await content.detect();
    const countAfter = content.messages.filter(message => message.type === 'NOW_PLAYING').length;
    const anchorB = content.ctx.reviewOverlayPorts.identifyMedia(video);
    assert.equal(countAfter, countBefore + 1, 'the B transition emits a new NOW_PLAYING');
    assert.notEqual(anchorB.mark, markBefore, 'the B anchor receives a fresh stream mark');
    const updated = content.latest();
    assert.equal(anchorB.mark, updated.mark, 'overlay and selector share the fresh mark');
    Object.assign(storedRef, { ids: Array.from(updated.ids), hasVideo: updated.hasVideo, mark: updated.mark, at: updated.detectedAt, coverUrls: Array.from(updated.covers) });
    now = initialAt + 3000;
    recent = { tracks: [2100, 2400, 2700].map(offset => ({ url: itemB.url, at: initialAt + offset })) };
    const switchedPanel = await panel.selectPlaying(1, items);
    assert.deepEqual(Array.from(switchedPanel, item => item.id), [itemB.id], 'the panel follows newly streaming B');
    const targets = [];
    const worker = vm.createContext({ ...base, diagBump() {},
      getMedia: async () => items, getPlaying: async () => storedRef, getBind: async () => learned, getRecent: async () => recent,
      loadSettings: async () => settings, hasOffscreen: () => false, downloadDirect: async url => targets.push(url) });
    vm.runInContext(mediaModule + clockModule + identityModule +
      section(workerSource, '  function isExactPlayingItem(', '  async function partitionMediaForRetention(') +
      section(workerSource, '  // src/shared/now-playing.ts', '  // src/shared/messages.ts') +
      section(workerSource, '  // src/shared/video-options.ts', '  // src/background/shortcut-download.ts'), worker);
    const chosenGroup = worker.playingVideoGroup(1, items, storedRef, recent, now, learned);
    assert.equal(chosenGroup, itemB.id);
    const oldRef = { ...storedRef, mark: markBefore, at: initialAt };
    const controlGroup = worker.playingVideoGroup(1, items, oldRef, recent, now, learned);
    assert.equal(controlGroup, itemA.id, 'control: the obsolete stream mark still points to A');
    const handler = worker.createPlayingDownloadHandler({ isFacebookUrl: () => true, isDead: () => false, persistReceipt: async () => {} });
    const ask = message => new Promise(resolve => handler(message, { tab: { id: 1, url: 'https://www.facebook.com/' } }, resolve));
    const options = await ask({ type: 'FACESCRAP_PLAYING_DOWNLOAD_OPTIONS', anchor: anchorB });
    assert.equal(options.ok, true); assert.deepEqual(Array.from(options.media.labels), ['1080p']);
    const staleAnchor = { ...anchorB, url: 'blob:https://www.facebook.com/source-A', mark: markBefore };
    assert.equal((await ask({ type: 'FACESCRAP_REQUEST_PLAYING_DOWNLOAD', anchor: staleAnchor, label: '720p' })).ok, false);
    assert.equal(targets.length, 0);
    const download = await ask({ type: 'FACESCRAP_REQUEST_PLAYING_DOWNLOAD', anchor: anchorB, label: '1080p' });
    assert.equal(download.ok, true); assert.deepEqual(targets, [itemB.url]);
    results.push({ file, markBefore, markAfter: anchorB.mark, nowPlayingMessagesBefore: countBefore, nowPlayingMessagesAfter: countAfter,
      learnedMarkBindings: JSON.parse(JSON.stringify(learned.markBind)), panelBefore: Array.from(initialPanel, item => item.url), panelAfter: Array.from(switchedPanel, item => item.url),
      freshTrackUrls: Array.from(recent.tracks, track => track.url), chosenGroup, controlGroup, options: JSON.parse(JSON.stringify(options)), targets });
    content.dispose();
  });
}
test.after(() => {
  const run = process.env.FACESCRAP_BLOB_RUN;
  if (!run) return;
  assert.match(run, /^[a-z0-9-]+$/);
  const output = path.join(root, 'tests/artifacts/fix107-content');
  fs.mkdirSync(output, { recursive: true });
  const hashes = Object.fromEntries(['content.js', 'content-recovery.js', 'service-worker.js', 'sidepanel/sidepanel.js'].map(file => [file, crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex')]));
  fs.writeFileSync(path.join(output, 'results-' + run + '.json'), JSON.stringify({ hashes, results }, null, 2));
});
