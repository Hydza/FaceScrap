// Synthetic Chrome download events and storage. No network or real downloads.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const source = fs.readFileSync(path.join(__dirname, '..', 'service-worker.js'), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
function section(first, after) {
  const start = source.indexOf(first), end = source.indexOf(after, start + first.length);
  assert.ok(start >= 0 && end > start, first);
  return source.slice(start, end);
}
function event() {
  const listeners = new Set();
  return { listeners, addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn),
    emit: value => { for (const listener of [...listeners]) listener(value); } };
}
function settlementHarness({ paused = false, deferredSearch = false } = {}) {
  const timers = new Map(), intervals = new Map(), receipts = [], responses = [];
  let sequence = 0, releaseSearch;
  const item = { id: 7, state: 'in_progress', paused, bytesReceived: 10 };
  const api = {
    onChanged: event(), onErased: event(),
    search: deferredSearch ? () => new Promise(resolve => { releaseSearch = resolve; }) : async () => [{ ...item }],
  };
  const context = vm.createContext({ Error, Promise, Date,
    setTimeout: (fn, ms) => { timers.set(++sequence, { fn, ms }); return sequence; }, clearTimeout: id => timers.delete(id),
    setInterval: (fn, ms) => { intervals.set(++sequence, { fn, ms }); return sequence; }, clearInterval: id => intervals.delete(id),
  });
  vm.runInContext(section('  // src/shared/download-settlement.ts', '  // src/shared/success-deduper.ts'), context);
  const promise = context.waitForDownloadSettlement(api, 7, { stallMs: 600 }).then(() => {
    receipts.push('confirmed'); responses.push({ ok: true });
  }, error => { responses.push({ ok: false, error: error.message }); });
  return { api, item, timers, intervals, receipts, responses, promise, releaseSearch: items => releaseSearch(items) };
}
function assertClean(h) {
  assert.equal(h.api.onChanged.listeners.size, 0);
  assert.equal(h.api.onErased.listeners.size, 0);
  assert.equal(h.timers.size, 0);
  assert.equal(h.intervals.size, 0);
}
for (const paused of [false, true]) {
  test(`erasing a ${paused ? 'paused' : 'running'} download settles its request without a false Saved receipt`, async () => {
    const h = settlementHarness({ paused }); await tick();
    h.api.onErased.emit(7); await tick();
    assert.equal(h.responses.length, 1, 'the UI must not wait forever after its download disappears');
    assert.equal(h.responses[0].ok, false);
    assert.match(h.responses[0].error, /removed|erased/i);
    assert.deepEqual(h.receipts, []);
    assertClean(h);
    await h.promise;
  });
}
test('erasure while the initial search is pending cannot be overwritten by its stale result', async () => {
  const h = settlementHarness({ deferredSearch: true });
  h.api.onErased.emit(7);
  h.releaseSearch([{ ...h.item }]); await tick();
  assert.equal(h.responses.length, 1);
  assert.equal(h.responses[0].ok, false);
  assert.deepEqual(h.receipts, []);
  assertClean(h);
});
test('erasing another download leaves the tracked one eligible for a confirmed receipt', async () => {
  const h = settlementHarness(); await tick();
  h.api.onErased.emit(8); await tick();
  assert.deepEqual(h.responses, []);
  h.api.onChanged.emit({ id: 7, state: { current: 'complete' } }); await h.promise;
  assert.deepEqual(h.receipts, ['confirmed']);
  assertClean(h);
});
test('erasing a completed history entry never removes or duplicates the confirmed receipt', async () => {
  const h = settlementHarness(); await tick();
  h.api.onChanged.emit({ id: 7, state: { current: 'complete' } }); await h.promise;
  h.api.onErased.emit(7); await tick();
  assert.deepEqual(h.receipts, ['confirmed']);
  assert.deepEqual(h.responses, [{ ok: true }]);
  assertClean(h);
});
function dashHarness({ mirrorFails = false } = {}) {
  const session = {}, transfers = [], saved = [], errors = [];
  const request = { tabId: 17, receiptId: 'v:fixture', videoUrl: 'https://fixture.fbcdn.net/video.mp4',
    audioUrl: 'https://fixture.fbcdn.net/audio.mp4', filename: 'fixture.mp4', saveAs: false };
  const context = vm.createContext({ Promise, Date, Error, performance,
    console: { error: (...args) => errors.push(args) },
    chrome: { runtime: { sendMessage: async () => {} }, storage: { session: {
      get: async key => ({ [key]: structuredClone(session[key]) }),
      set: async entries => { if (mirrorFails) throw new Error('QUOTA_BYTES'); Object.assign(session, structuredClone(entries)); },
    } } },
    runDownloadDash: () => new Promise((resolve, reject) => { transfers.push({ resolve, reject }); }),
    diagLog() {}, diagError() {}, redactUrl: () => '[fixture URL]', hasOffscreen: () => true,
    isFbcdn: url => typeof url === 'string' && url.startsWith('https://fixture.fbcdn.net/'),
    SAVED_ID_MAX: 8192, SAVED_THUMB_MAX: 1024, SAVED_LABEL_MAX: 16,
    MEDIA_KINDS: new Set(['video']), MEDIA_SOURCES: new Set(['video']),
    addSaved: async (tabId, receipt) => saved.push({ tabId, receipt }),
  });
  vm.runInContext([
    section('  function createChainLock()', '  function keyedSerialQueue()'),
    section('  function dashDownloadKey(', '  var DownloadInterruptedError'),
    section('  // src/shared/success-deduper.ts', '  // src/shared/track-fetch.ts'),
    'var DEDUP_WINDOW_MS = 10000; var dashDeduper = createSuccessDeduper(DEDUP_WINDOW_MS, () => performance.now());',
    section('  var DASH_DEDUP_STORAGE_KEY', '  var activeBeat'),
    'var activeDashDownloads = new Map();',
    section('  var dashChain =', '  async function runDownloadDash('),
    section('  // src/background/download-handler.ts', '  // src/background/content-script-recovery.ts'),
  ].join('\n'), context);
  const handler = context.createDownloadHandler({ isDead: () => false });
  return { context, transfers, session, request, saved, errors,
    download: (changes = {}) => context.downloadDash({ ...request, ...changes }),
    ask: () => new Promise(resolve => handler.handle({ ...request, type: 'FACESCRAP_DOWNLOAD_DASH',
      receipt: { id: request.receiptId, kind: 'video', source: 'video' } }, {}, resolve)),
  };
}
test('download paths reject Windows device names, trailing dots and trailing spaces', () => {
  const sanitize = dashHarness().context.sanitizeDownloadFilename;
  for (const filename of ['CON.mp4', 'FaceScrap/COM3.extra.mp4', 'folder./video.mp4', 'folder /video.mp4', 'video.mp4.']) {
    assert.equal(sanitize(filename), undefined, filename);
  }
  assert.equal(sanitize('FaceScrap/_CON.mp4'), 'FaceScrap/_CON.mp4');
});
test('simultaneous DASH requests report one physical download and one deduplicated success', async () => {
  const h = dashHarness(), first = h.ask(), second = h.ask(); await tick();
  assert.equal(h.transfers.length, 1);
  h.transfers[0].resolve();
  const results = await Promise.all([first, second]);
  assert.deepEqual(results.map(result => ({ ...result })), [{ ok: true }, { ok: true, deduped: true }]);
  assert.equal(h.saved.length, 1, 'one completed file creates one receipt write');
});
test('a failed persistent dedup mirror still reports an in-memory repeat as deduplicated', async () => {
  const h = dashHarness({ mirrorFails: true }), first = h.ask(); await tick();
  h.transfers[0].resolve(); assert.equal((await first).ok, true);
  assert.deepEqual({ ...await h.ask() }, { ok: true, deduped: true });
  assert.equal(h.transfers.length, 1);
  assert.equal(h.saved.length, 1);
  assert.equal(h.errors.length, 1);
});
test('a persisted completion remains deduplicated after the in-memory deduper is restarted', async () => {
  const h = dashHarness(), first = h.download(); await tick(); h.transfers[0].resolve();
  assert.equal(await first, true);
  h.context.dashDeduper = h.context.createSuccessDeduper(10000, () => performance.now());
  assert.equal(await h.download(), false);
  assert.equal(h.transfers.length, 1);
});
test('explicit DASH jobs collapse concurrent transfers but a later click downloads again', async () => {
  const h = dashHarness();
  const job = () => ({ signal: new AbortController().signal });
  const first = h.download({ job: job() });
  const concurrent = h.download({ job: job() });
  await tick();
  assert.equal(h.transfers.length, 1);
  h.transfers[0].resolve();
  assert.deepEqual(await Promise.all([first, concurrent]), [true, false]);
  const later = h.download({ job: job() });
  await tick();
  assert.equal(h.transfers.length, 2);
  h.transfers[1].resolve();
  assert.equal(await later, true);
});
test('a failed collapsed DASH request can be retried and keeps distinct jobs serialized', async () => {
  const h = dashHarness();
  const first = h.download().then(() => assert.fail('must fail'), error => error.message);
  const duplicate = h.download().then(() => assert.fail('must fail'), error => error.message);
  const other = h.download({ receiptId: 'v:other', filename: 'other.mp4' }); await tick();
  assert.equal(h.transfers.length, 1); h.transfers[0].reject(new Error('fixture merge failed'));
  assert.equal(await first, 'fixture merge failed'); assert.equal(await duplicate, 'fixture merge failed');
  await tick(); assert.equal(h.transfers.length, 2);
  const retry = h.download(); await tick(); assert.equal(h.transfers.length, 2);
  h.transfers[1].resolve(); assert.equal(await other, true);
  await tick(); assert.equal(h.transfers.length, 3); h.transfers[2].resolve(); assert.equal(await retry, true);
});
