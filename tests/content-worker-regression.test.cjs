// Synthetic regression coverage of the production bundles. No network/downloads.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const workerSource = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
function section(source, first, after) {
  const start = source.indexOf(first), end = source.indexOf(after, start + first.length);
  assert.ok(start >= 0 && end > start, first);
  return source.slice(start, end);
}
function existingFixture(file, expose, transform = s => s) {
  let source = fs.readFileSync(path.join(__dirname, file), 'utf8');
  source = transform(source.slice(0, source.indexOf('for (const file of')));
  const ctx = vm.createContext({ require, __dirname, console, setTimeout, clearTimeout, URL, URLSearchParams, TextEncoder, atob, btoa });
  vm.runInContext(source + '\nglobalThis.fixture = {' + expose + '};', ctx);
  return ctx.fixture;
}
function workerFixture(ref, urls = ['https://fixture.fbcdn.net/12345.mp4', 'https://fixture.fbcdn.net/67890.mp4']) {
  const downloaded = [], context = vm.createContext({ URL, URLSearchParams, TextEncoder, atob, btoa, Date,
    DEFAULT_SETTINGS: { filenameTemplate: 'fixture-{id}' }, diagBump() {},
    loadSettings: async () => ({ inPageButton: true, directDownload: true, videosOnly: false, minResolution: 0, defaultQuality: 'highest', filenameTemplate: 'fixture-{id}' }),
    getMedia: async () => urls.map(url => ({ ...context.makeItem(url, context.mediaKindFromUrl(url) ?? 'video', 'video', 'dom', Date.now()), height: 720 })),
    getPlaying: async () => ref.current ?? ref, getBind: async () => ({}), getRecent: async () => undefined,
    playingVideoGroup: () => ref.group, rememberedVideoGroup: (_tid, _sig, found) => found, playingIdentity: () => '',
    hasOffscreen: () => false, downloadDirect: async url => downloaded.push(url)
  });
  vm.runInContext(section(workerSource, '  // src/shared/media-id.ts', '  // src/shared/playing-clock.ts') +
    section(workerSource, '  function isExactPlayingItem(', '  async function partitionMediaForRetention(') +
    section(workerSource, '  // src/shared/video-options.ts', '  // src/background/shortcut-download.ts'), context);
  const handler = context.createPlayingDownloadHandler({ isFacebookUrl: () => true, isDead: () => false, persistReceipt: async () => {} });
  return { context, downloaded, ask: message => new Promise(resolve => handler(message, { tab: { id: 1, url: 'https://www.facebook.com/' } }, resolve)) };
}
const anchorFor = url => ({ kind: 'video', url, vid: '', mark: url.replace(/#/g, '').slice(0, 200) });
test('worker refuses options/download when an anchor belongs to another video of the same kind', async () => {
  const ref = { hasVideo: true, ids: ['asset:/12345.mp4'], mark: 'https://fixture.fbcdn.net/12345.mp4' };
  const h = workerFixture(ref), anchor = anchorFor('https://fixture.fbcdn.net/67890.mp4');
  for (const type of ['FACESCRAP_PLAYING_DOWNLOAD_OPTIONS', 'FACESCRAP_REQUEST_PLAYING_DOWNLOAD']) {
    assert.equal((await h.ask({ type, anchor, label: '720p' })).ok, false);
  }
  assert.equal(h.downloaded.length, 0);
});
test('options echo the confirmed anchor and click rejects a later current-video change', async () => {
  const ref = { current: { hasVideo: true, ids: ['asset:/12345.mp4'], mark: 'https://fixture.fbcdn.net/12345.mp4' } };
  const h = workerFixture(ref), anchor = anchorFor('https://fixture.fbcdn.net/12345.mp4');
  const response = await h.ask({ type: 'FACESCRAP_PLAYING_DOWNLOAD_OPTIONS', anchor });
  assert.equal(response.ok, true); assert.deepEqual(JSON.parse(JSON.stringify(response.anchor)), anchor);
  ref.current = { hasVideo: true, ids: ['asset:/67890.mp4'], mark: 'https://fixture.fbcdn.net/67890.mp4' };
  assert.equal((await h.ask({ type: 'FACESCRAP_REQUEST_PLAYING_DOWNLOAD', anchor, label: '720p' })).ok, false);
  assert.equal(h.downloaded.length, 0);
});
test('blob/no-src MSE uses the shared video mark, and shortcut still downloads current media', async () => {
  const url = 'https://fixture.fbcdn.net/12345.mp4', ref = { hasVideo: true, ids: [], mark: 'vm:document:1', group: 'asset:/12345.mp4' };
  const h = workerFixture(ref, [url]);
  for (const blob of ['', 'blob:https://www.facebook.com/source']) {
    const anchor = { kind: 'video', url: blob, vid: '', mark: ref.mark };
    assert.equal((await h.ask({ type: 'FACESCRAP_PLAYING_DOWNLOAD_OPTIONS', anchor })).ok, true);
    assert.equal((await h.ask({ type: 'FACESCRAP_REQUEST_PLAYING_DOWNLOAD', anchor, label: '720p' })).ok, true);
  }
  assert.equal((await h.ask({ type: 'FACESCRAP_PLAYING_DOWNLOAD_OPTIONS', anchor: { kind: 'video', url: '', vid: '', mark: 'vm:other:1' } })).ok, false);
  assert.equal((await h.ask({ type: 'FACESCRAP_REQUEST_PLAYING_DOWNLOAD' })).ok, true);
  assert.deepEqual(h.downloaded, [url, url, url]);
});
test('renewed signed links still identify the same video, images download normally, and missing labels do not substitute another quality', async () => {
  const url = 'https://fixture.fbcdn.net/12345.mp4?oe=FFFF&oh=new';
  const h = workerFixture({ hasVideo: true, ids: ['asset:/12345.mp4'], mark: url }, [url]);
  assert.equal((await h.ask({ type: 'FACESCRAP_REQUEST_PLAYING_DOWNLOAD', anchor: anchorFor(url.replace('oh=new', 'oh=old')), label: '720p' })).ok, true);
  assert.equal((await h.ask({ type: 'FACESCRAP_REQUEST_PLAYING_DOWNLOAD', anchor: anchorFor(url), label: '1080p' })).ok, false);
  assert.deepEqual(h.downloaded, [url]);
  const image = 'https://fixture.fbcdn.net/12345.jpg';
  const photo = workerFixture({ hasVideo: false, ids: ['asset:/12345.jpg'], mark: '' }, [image]);
  const anchor = { kind: 'image', url: image, vid: '', mark: '' };
  assert.equal((await photo.ask({ type: 'FACESCRAP_PLAYING_DOWNLOAD_OPTIONS', anchor })).media.kind, 'image');
  assert.equal((await photo.ask({ type: 'FACESCRAP_REQUEST_PLAYING_DOWNLOAD', anchor })).ok, true);
  assert.deepEqual(photo.downloaded, [image]);
});
for (const file of ['content.js', 'content-recovery.js']) {
  test(`${file}: mismatched options leave the other visible video without a download button`, async () => {
    const f = existingFixture('overlay.test.cjs', 'harness, rect'), h = f.harness(file);
    const a = h.media('video', f.rect(20, 20, 300, 220), '12345'); a.paused = false;
    const b = h.media('video', f.rect(550, 20, 400, 300), '67890'); b.paused = true;
    const worker = workerFixture({ hasVideo: true, ids: ['asset:/12345.mp4'], mark: a.src });
    const pending = h.overlay.refresh(); h.replies[0](await worker.ask(h.requests[0])); await pending;
    assert.equal(h.shown(), false); assert.equal(worker.downloaded.length, 0); h.overlay.dispose();
  });
  test(`${file}: options for another anchor are rejected even when kind matches`, async () => {
    const f = existingFixture('overlay.test.cjs', 'harness, rect'), h = f.harness(file);
    h.media('video', f.rect(200, 100, 600, 600), '12345');
    const pending = h.overlay.refresh();
    h.replies[0]({ ok: true, media: { kind: 'video', labels: ['720p'] }, anchor: anchorFor('https://fixture.fbcdn.net/67890.mp4') }); await pending;
    assert.equal(h.shown(), false); h.overlay.dispose();
  });
  test(`${file}: selector and overlay share identity for blob, no-src, ranged and background media`, async () => {
    const f = existingFixture('playing-detection.test.cjs', 'harness, Video, Element, bounds', s => s
      .replace('return { messages, relayed, body, location,', 'return { ctx, messages, relayed, body, location,')
      .replace('ctx.createDownloadOverlay = () => ({ refresh: async () => {}, showResult: noop, dispose: noop });', 'ctx.createDownloadOverlay = ports => { ctx.reviewOverlayPorts = ports; return { refresh: async () => {}, showResult: noop, dispose: noop }; };'));
    const h = f.harness(file), video = h.add(new f.Video(f.bounds(200, 100, 600, 600)));
    for (const url of ['blob:https://www.facebook.com/stream', '', 'https://fixture.fbcdn.net/12345.mp4?bytestart=100&byteend=200']) {
      video.src = video.currentSrc = url; await h.detect();
      const anchor = h.ctx.reviewOverlayPorts.identifyMedia(video);
      assert.equal(anchor.kind, 'video'); assert.equal(anchor.url, url); assert.equal(anchor.mark, h.latest().mark);
      if (!url || url.startsWith('blob:')) assert.ok(anchor.mark.startsWith('vm:fixture-document:'));
      else assert.equal(anchor.mark, url);
    }
    h.dispose();
    const background = f.harness(file), element = background.add(new f.Element(f.bounds(200, 100, 600, 600)));
    element.style.backgroundImage = 'url("https://fixture.fbcdn.net/background.jpg")'; await background.detect();
    const anchor = background.ctx.reviewOverlayPorts.identifyMedia(element);
    assert.equal(anchor.kind, 'image'); assert.equal(anchor.url, background.latest().covers[0]); background.dispose();
  });
}
function settlementFixture(options = {}, initialPaused = false) {
  const listeners = new Set(), timers = new Map(), intervals = new Map(), cancelled = [], receipts = [];
  let next = 0, clock = 0, resolved = false, rejected;
  const item = { id: 7, state: 'in_progress', paused: initialPaused, bytesReceived: 10 };
  const api = { onChanged: { addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn) }, search: async () => [{ ...item }], cancel: async id => cancelled.push(id) };
  const ctx = vm.createContext({ Error, Promise, Date: { now: () => clock },
    setTimeout: (fn, ms) => { timers.set(++next, { fn, ms }); return next; }, clearTimeout: id => timers.delete(id),
    setInterval: (fn, ms) => { intervals.set(++next, { fn, ms }); return next; }, clearInterval: id => intervals.delete(id) });
  vm.runInContext(section(workerSource, '  // src/shared/download-settlement.ts', '  // src/shared/success-deduper.ts'), ctx);
  const promise = ctx.waitForDownloadSettlement(api, 7, options).then(() => { resolved = true; receipts.push('confirmed'); }, err => { rejected = err; });
  return { api, ctx, item, timers, intervals, listeners, cancelled, receipts, promise, resolved: () => resolved, rejected: () => rejected,
    clock: ms => { clock = ms; }, emit: delta => { for (const fn of [...listeners]) fn({ id: 7, ...delta }); } };
}
test('pause/resume preserves completion listener and records the receipt only on complete', async () => {
  const h = settlementFixture({ stallMs: 600 }); await tick();
  h.item.paused = true; h.emit({ paused: { current: true } }); await tick();
  assert.equal(h.listeners.size, 1); assert.equal(h.rejected(), undefined); assert.deepEqual(h.receipts, []);
  h.item.paused = false; h.emit({ paused: { current: false } });
  h.item.state = 'complete'; h.emit({ state: { current: 'complete' } }); await h.promise;
  assert.deepEqual(h.receipts, ['confirmed']); assert.equal(h.listeners.size, 0); assert.equal(h.intervals.size, 0);
});
test('paused initial downloads suspend polling and preserve the remaining timeout budget', async () => {
  const h = settlementFixture({ stallMs: 600, timeoutMs: 1000, cancelOnTimeout: true }, true); await tick();
  assert.equal(h.timers.size, 0); assert.equal(h.intervals.size, 0); assert.equal(h.rejected(), undefined);
  h.clock(50000); h.item.paused = false; h.emit({ paused: { current: false } });
  assert.equal([...h.timers.values()][0].ms, 1000);
  h.clock(50300); h.item.paused = true; h.emit({ paused: { current: true } });
  assert.equal(h.timers.size, 0);
  h.clock(90000); h.item.paused = false; h.emit({ paused: { current: false } });
  assert.equal([...h.timers.values()][0].ms, 700);
  const timeout = [...h.timers.values()][0]; timeout.fn(); await tick(); await h.promise;
  assert.match(h.rejected().message, /timed out/); assert.deepEqual(h.cancelled, [7]); assert.equal(h.listeners.size, 0);
});
test('interruption while paused terminates and clears every timer without a receipt', async () => {
  const h = settlementFixture({ stallMs: 600, timeoutMs: 1000 }); await tick();
  h.item.paused = true; h.emit({ paused: { current: true } }); h.emit({ state: { current: 'interrupted' }, error: { current: 'USER_CANCELED' } }); await h.promise;
  assert.match(h.rejected().message, /USER_CANCELED/); assert.equal(h.listeners.size, 0); assert.equal(h.intervals.size, 0); assert.equal(h.timers.size, 0); assert.deepEqual(h.receipts, []);
});
test('timeout search racing with pause never cancels a paused download', async () => {
  const h = settlementFixture({ timeoutMs: 1000, cancelOnTimeout: true }); await tick();
  let releaseSearch; h.api.search = () => new Promise(resolve => { releaseSearch = resolve; });
  [...h.timers.values()][0].fn();
  h.item.paused = true; h.emit({ paused: { current: true } });
  releaseSearch([{ ...h.item }]); await tick();
  assert.equal(h.rejected(), undefined); assert.deepEqual(h.cancelled, []); assert.equal(h.listeners.size, 1);
  h.item.state = 'complete'; h.emit({ state: { current: 'complete' }, paused: { current: true } }); await h.promise;
  assert.deepEqual(h.receipts, ['confirmed']);
});
test('stall state is reset by pause/resume and still terminates a later active stall', async () => {
  const h = settlementFixture({ stallMs: 600 }); await tick();
  const sample = async () => { [...h.intervals.values()][0].fn(); await tick(); };
  await sample(); await sample(); await sample(); // 500 ms idle after baseline.
  h.item.paused = true; h.emit({ paused: { current: true } });
  assert.equal(h.intervals.size, 0);
  h.item.paused = false; h.emit({ paused: { current: false } });
  await sample(); await sample(); assert.equal(h.rejected(), undefined);
  await sample(); await sample(); await h.promise;
  assert.match(h.rejected().message, /stopped making progress/); assert.equal(h.listeners.size, 0); assert.equal(h.intervals.size, 0);
});
test('the real direct-download handler persists one Saved receipt after pause/resume/complete', async () => {
  const listeners = new Set(), saved = [], keepalive = [];
  const item = { id: 81, state: 'in_progress', paused: false, bytesReceived: 12 };
  const downloads = { download: async () => 81, search: async () => [{ ...item }], onChanged: { addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn) } };
  const ctx = vm.createContext({ chrome: { downloads }, Error, Promise, Date, setTimeout, clearTimeout, setInterval, clearInterval,
    DIRECT_STALL_MS: 60000, startKeepalive: () => { keepalive.push('start'); return () => keepalive.push('stop'); },
    MEDIA_KINDS: new Set(['video', 'image', 'audio']), MEDIA_SOURCES: new Set(['video', 'page']), SAVED_ID_MAX: 1024, SAVED_THUMB_MAX: 1024, SAVED_LABEL_MAX: 16,
    isFbcdn: url => new URL(url).hostname.endsWith('.fbcdn.net'), diagError() {}, diagLog() {}, redactUrl: () => '', errorText: err => err.message,
    addSaved: async (tab, receipt) => saved.push(receipt) });
  vm.runInContext(section(workerSource, '  // src/shared/download-settlement.ts', '  // src/shared/success-deduper.ts') +
    section(workerSource, '  async function downloadDirect(', '  // src/background/download-handler.ts') +
    section(workerSource, '  // src/background/download-handler.ts', '  // src/background/content-script-recovery.ts'), ctx);
  const handler = ctx.createDownloadHandler({ isDead: () => false });
  const response = new Promise(resolve => handler.handle({ type: 'FACESCRAP_DOWNLOAD_DIRECT', tabId: 17, url: 'https://fixture.fbcdn.net/synthetic.mp4', filename: 'synthetic.mp4', receipt: { id: 'v:synthetic', kind: 'video', source: 'video' } }, {}, resolve));
  const emit = delta => { for (const fn of [...listeners]) fn({ id: 81, ...delta }); };
  await tick(); item.paused = true; emit({ paused: { current: true } }); await tick();
  assert.equal(listeners.size, 1); assert.equal(saved.length, 0); assert.deepEqual(keepalive, ['start']);
  item.paused = false; emit({ paused: { current: false } }); item.state = 'complete'; emit({ state: { current: 'complete' } });
  assert.equal((await response).ok, true); assert.equal(saved.length, 1); assert.equal(saved[0].id, 'v:synthetic'); assert.deepEqual(keepalive, ['start', 'stop']); assert.equal(listeners.size, 0);
});
function removedFixture() {
  let onRemoved, resolveReady; const calls = [], state = { media_17: ['closed'], saved_17: ['receipt'], media_18: ['open'], saved_18: ['receipt'] };
  const consent = { enabled: false, ready: new Promise(resolve => { resolveReady = resolve; }) };
  const context = vm.createContext({ privacyConsent: consent,
    chrome: { tabs: { onRemoved: { addListener: fn => { onRemoved = fn; } } } },
    tabLifecycle: { markDead: tid => calls.push(`dead:${tid}`) }, diagObserver: { removeTab: tid => calls.push(`diag:${tid}`) },
    recentObserver: { dispose: tid => calls.push(`recent:${tid}`) }, tabSurface: new Map(), downloadJobs: { cancelTab() {} },
    purgeTab: async tid => { calls.push(`purge:${tid}`); delete state[`media_${tid}`]; delete state[`saved_${tid}`]; }, isExpectedLifecycleStop: () => false, diagError() {} });
  vm.runInContext(section(workerSource, '  chrome.tabs.onRemoved.addListener(', '  chrome.tabs.onUpdated.addListener('), context);
  return { calls, state, close: tid => onRemoved(tid), ready: enabled => { consent.enabled = enabled; resolveReady(enabled); } };
}
test('tab closed during bootstrap is blocked immediately and purged after accepted consent is ready', async () => {
  const h = removedFixture(); h.close(17);
  assert.ok(h.calls.includes('dead:17')); assert.equal(h.calls.includes('purge:17'), false);
  h.ready(true); await tick();
  assert.ok(h.calls.includes('purge:17')); assert.deepEqual(Object.keys(h.state).sort(), ['media_18', 'saved_18']);
});
test('tab removal before unaccepted consent never initiates capture cleanup or collection', async () => {
  const h = removedFixture(); h.close(17); h.ready(false); await tick();
  assert.equal(h.calls.some(call => call.startsWith('purge:')), false); assert.ok(h.state.media_18); assert.ok(h.state.saved_18);
});
