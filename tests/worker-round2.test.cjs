// Production Chrome event/message seams with synthetic storage; no browser/network.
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
function navigationHarness({ bootstrap = false, holdTabGet = false } = {}) {
  const session = {}, trace = [], errors = [], navigation = {}, closed = new Set(), pendingGets = [];
  let onRemoved, onMessage, releaseConsent;
  const consent = {
    enabled: !bootstrap,
    ready: bootstrap ? new Promise(resolve => { releaseConsent = resolve; }) : Promise.resolve(true),
  };
  const chrome = {
    tabs: {
      get: async id => {
        if (closed.has(id)) throw new Error('No tab');
        if (holdTabGet) return new Promise(resolve => pendingGets.push(() => resolve({ id })));
        return { id };
      },
      onRemoved: { addListener: callback => { onRemoved = callback; } },
    },
    storage: {
      onChanged: { addListener() {} }, local: { get: async () => ({}) },
      session: {
        get: async key => key === null ? structuredClone(session) : { [key]: structuredClone(session[key]) },
        set: async entries => { Object.assign(session, structuredClone(entries)); trace.push(['set', Object.keys(entries)]); },
        remove: async keys => { for (const key of Array.isArray(keys) ? keys : [keys]) delete session[key]; trace.push(['remove', keys]); },
      },
    },
    runtime: { onMessage: { addListener: callback => { onMessage = callback; } } },
    action: { setBadgeText: async () => {} },
    webNavigation: Object.fromEntries(['onBeforeNavigate', 'onCommitted', 'onErrorOccurred'].map(name => [name, { addListener: callback => { navigation[name] = callback; } }])),
  };
  const ctx = vm.createContext({
    chrome, URL, URLSearchParams, TextEncoder, atob, btoa, Date, Error, Promise,
    console: { error: (...args) => errors.push(args), warn() {} },
    FB_URL: /^https:\/\/([^/]+\.)?facebook\.com(?:[/?#]|$)/i,
    privacyConsent: consent, tabSurface: new Map(), surfaceOf: () => 'page',
    recentObserver: { reset() {}, dispose() {} }, diagObserver: { removeTab() {} }, forgetVideoGroupMemory() {},
    handleBindingMessage: () => false, handleSettingsMessage: () => false, handlePlayingDownload: () => false,
    downloads: { handle: () => false }, downloadJobs: { cancelTab() {} }, setBadge: async () => {},
  });
  vm.runInContext([
    section('  // src/shared/diag.ts', '  // src/shared/diag-store.ts'),
    section('  // src/background/tab-lifecycle.ts', '  // src/background/binding-handler.ts'),
    section('  function chromeDocumentIdentity(', '  var recentObserver'),
    section('  var networkTracksSeen', '  chrome.webRequest.onBeforeRequest.addListener('),
  ].join('\n'), ctx);
  ctx.captureStorageReady = consent.ready.then(() => ctx.ensureCaptureHeadroom());
  ctx.tabLifecycle = ctx.createTabLifecycle(ctx.captureStorageReady);
  vm.runInContext([
    section('  function isViewerContinuation(', '  var badgeColorReady'),
    section('  chrome.tabs.onRemoved.addListener(', '  chrome.tabs.onUpdated.addListener('),
  ].join('\n'), ctx);
  session.media_17 = [ctx.makeItem('https://fixture.fbcdn.net/old.jpg', 'image', 'page', 'dom', 1)];
  session.saved_17 = [{ id: 'i:old', kind: 'image', source: 'page', savedAt: 1 }];
  session.media_18 = [ctx.makeItem('https://fixture.fbcdn.net/other.jpg', 'image', 'page', 'dom', 1)];
  const event = (documentId, url = 'https://www.facebook.com/groups/new/') => ({ tabId: 17, frameId: 0, url, ...(documentId === undefined ? {} : { documentId }) });
  return {
    ctx, session, trace, errors, consent,
    navigate: (documentId = 'new-doc', url) => { const details = event(documentId, url); navigation.onBeforeNavigate(details); navigation.onCommitted(details); },
    before: (documentId = 'new-doc', url) => navigation.onBeforeNavigate(event(documentId, url)),
    commit: (documentId = 'new-doc', url) => navigation.onCommitted(event(documentId, url)),
    abort: (documentId = 'new-doc', url) => navigation.onErrorOccurred(event(documentId, url)),
    close: () => { closed.add(17); onRemoved(17); },
    releaseGets: () => { for (const release of pendingGets.splice(0)) release(); },
    ready: enabled => { consent.enabled = enabled; releaseConsent(enabled); },
    capture: (documentId = 'new-doc', name = 'new') => new Promise(resolve => onMessage({ type: 'MEDIA_FOUND', documentToken: 'fixture-document', items: [ctx.makeItem(`https://fixture.fbcdn.net/${name}.jpg`, 'image', 'page', 'dom', 2)] }, { tab: { id: 17 }, documentId, frameId: 0 }, resolve)),
  };
}
test('navigation never erases a newly acknowledged observation while tab lookup is pending', async () => {
  const h = navigationHarness({ holdTabGet: true });
  h.navigate();
  assert.equal((await h.capture()).ok, true);
  h.releaseGets(); await tick();
  assert.deepEqual(h.session.media_17.map(item => item.url), ['https://fixture.fbcdn.net/new.jpg']);
  assert.equal(h.session.saved_17.length, 1);
  assert.equal(h.session.media_18[0].url, 'https://fixture.fbcdn.net/other.jpg');
  assert.equal(h.errors.length, 0);
});
test('navigation at worker bootstrap clears the old page before accepting the new document', async () => {
  const h = navigationHarness({ bootstrap: true });
  h.navigate();
  const capture = h.capture();
  assert.equal(h.session.media_17[0].url, 'https://fixture.fbcdn.net/old.jpg');
  h.ready(true);
  assert.equal((await capture).ok, true); await tick();
  assert.deepEqual(h.session.media_17.map(item => item.url), ['https://fixture.fbcdn.net/new.jpg']);
  assert.equal(h.session.saved_17.length, 1);
  assert.equal(h.errors.length, 0);
});
test('navigation without a browser document id still reserves cleanup ahead of capture', async () => {
  const h = navigationHarness({ holdTabGet: true });
  h.navigate(null);
  assert.equal((await h.capture()).ok, true); h.releaseGets(); await tick();
  assert.deepEqual(h.session.media_17.map(item => item.url), ['https://fixture.fbcdn.net/new.jpg']);
  assert.equal(h.errors.length, 0);
});
test('several navigation events during bootstrap keep only the latest document capture', async () => {
  const h = navigationHarness({ bootstrap: true });
  h.navigate('first-doc', 'https://www.facebook.com/groups/first/');
  h.navigate('second-doc', 'https://www.facebook.com/groups/second/');
  const capture = h.capture('second-doc', 'second'); h.ready(true);
  assert.equal((await capture).ok, true); await tick();
  assert.deepEqual(h.session.media_17.map(item => item.url), ['https://fixture.fbcdn.net/second.jpg']);
  assert.equal((await h.capture('first-doc', 'stale')).ok, false);
  assert.equal(h.session.saved_17.length, 1);
  assert.equal(h.errors.length, 0);
});
test('a tab closed before consent resolves cannot replay navigation or recreate receipts', async () => {
  const h = navigationHarness({ bootstrap: true });
  h.navigate(); h.close(); h.ready(true); await tick();
  assert.equal((await h.capture()).ok, false);
  assert.equal(Object.keys(h.session).some(key => /^(?:media|playing|recent|saved|bind|playing_pin)_17$/.test(key)), false);
  assert.equal(h.session.media_18[0].url, 'https://fixture.fbcdn.net/other.jpg');
  assert.equal(h.errors.length, 0);
});
test('navigation while consent remains unaccepted performs no capture or receipt writes', async () => {
  const h = navigationHarness({ bootstrap: true });
  h.navigate(); const capture = h.capture(); h.ready(false);
  assert.equal((await capture).ok, false); await tick();
  assert.equal(h.trace.some(([operation, keys]) => operation === 'remove' || keys.some(key => /^(?:media|playing|recent|saved|bind)_/.test(key))), false);
  assert.equal(h.errors.length, 0);
});
test('failed navigation during bootstrap restores the old document without clearing it', async () => {
  const h = navigationHarness({ bootstrap: true });
  h.ctx.tabLifecycle.commitDocument(17, 'chrome:old-doc');
  h.before('new-doc'); h.abort('new-doc'); h.ready(true); await tick();
  assert.equal((await h.capture('old-doc', 'after-abort')).ok, true);
  assert.deepEqual(h.session.media_17.map(item => item.url), ['https://fixture.fbcdn.net/old.jpg', 'https://fixture.fbcdn.net/after-abort.jpg']);
  assert.equal((await h.capture('new-doc', 'stale')).ok, false);
  assert.equal(h.errors.length, 0);
});
test('viewer continuation during bootstrap preserves its library and receipts', async () => {
  const h = navigationHarness({ bootstrap: true });
  h.navigate('viewer-doc', 'https://www.facebook.com/reel/12345/'); h.ready(true); await tick();
  assert.equal((await h.capture('viewer-doc', 'viewer')).ok, true);
  assert.deepEqual(h.session.media_17.map(item => item.url), ['https://fixture.fbcdn.net/old.jpg', 'https://fixture.fbcdn.net/viewer.jpg']);
  assert.equal(h.session.saved_17.length, 1);
  assert.equal(h.errors.length, 0);
});
test('a committed navigation still clears its previous page when the next bootstrap navigation aborts', async () => {
  const h = navigationHarness({ bootstrap: true });
  h.navigate('first-doc', 'https://www.facebook.com/groups/first/');
  h.before('second-doc', 'https://www.facebook.com/groups/second/');
  h.abort('second-doc', 'https://www.facebook.com/groups/second/');
  h.ready(true); await tick();
  assert.equal((await h.capture('first-doc', 'first-after-abort')).ok, true);
  assert.deepEqual(h.session.media_17.map(item => item.url), ['https://fixture.fbcdn.net/first-after-abort.jpg']);
  assert.equal(h.session.saved_17.length, 1);
  assert.equal(h.errors.length, 0);
});
test('a later viewer continuation cannot cancel cleanup of an already committed full navigation', async () => {
  const h = navigationHarness({ bootstrap: true });
  h.navigate('first-doc', 'https://www.facebook.com/groups/first/');
  h.navigate('viewer-doc', 'https://www.facebook.com/reel/12345/');
  const current = h.capture('viewer-doc', 'viewer'); h.ready(true);
  assert.equal((await current).ok, true); await tick();
  assert.deepEqual(h.session.media_17.map(item => item.url), ['https://fixture.fbcdn.net/viewer.jpg']);
  assert.equal(h.session.saved_17.length, 1);
  assert.equal(h.errors.length, 0);
});
const SESSION_QUOTA = 10 * 1024 * 1024;
const bytesOf = entries => Buffer.byteLength(JSON.stringify(entries));
function receiptHarness({ reserveBytes = 512 * 1024, saved = [] } = {}) {
  const session = { capture_control_headroom_v1: '0'.repeat(reserveBytes) }, errors = [], completed = [];
  if (saved.length) session.saved_17 = structuredClone(saved);
  const ctx = vm.createContext({
    Error, Promise, Date, URL, URLSearchParams, TextEncoder, atob, btoa,
    console: { error: (...args) => errors.push(args), warn() {} },
    downloadDirect: async url => { completed.push(url); },
    chrome: { storage: {
      onChanged: { addListener() {} }, local: { get: async () => ({}) },
      session: {
        get: async key => key === null ? structuredClone(session) : { [key]: structuredClone(session[key]) },
        set: async values => {
          const candidate = { ...session, ...structuredClone(values) };
          if (bytesOf(candidate) > SESSION_QUOTA) throw new Error('QUOTA_BYTES quota exceeded');
          Object.assign(session, structuredClone(values));
        },
        remove: async keys => { for (const key of Array.isArray(keys) ? keys : [keys]) delete session[key]; },
      },
    } },
  });
  vm.runInContext(section('  // src/shared/diag.ts', '  // src/shared/diag-store.ts') + '\n' + section('  // src/background/download-handler.ts', '  // src/background/content-script-recovery.ts'), ctx);
  const rowFor = index => ctx.makeItem(`https://fixture.fbcdn.net/${1000000 + index}.jpg?token=${'x'.repeat(3000)}`, 'image', 'page', 'dom', 1);
  const n = Math.floor((SESSION_QUOTA - bytesOf(session) - 1000) / (bytesOf(rowFor(0)) + 1));
  for (let i = 0; i < n; i++) (session[`media_${100 + Math.floor(i / 500)}`] ??= []).push(rowFor(i));
  const last = session[`media_${100 + Math.floor((n - 1) / 500)}`].at(-1);
  last.url += 'x'.repeat(SESSION_QUOTA - 40 - bytesOf(session));
  assert.ok(last.url.length <= 8192);
  assert.equal(SESSION_QUOTA - bytesOf(session), 40);
  const captures = JSON.stringify(Object.fromEntries(Object.entries(session).filter(([key]) => key.startsWith('media_'))));
  const handler = ctx.createDownloadHandler({ isDead: () => false });
  return {
    ctx, session, errors, completed, captures,
    download: (tabId = 17, id = 'new') => new Promise(resolve => handler.handle({
      type: 'FACESCRAP_DOWNLOAD_DIRECT', tabId,
      url: `https://fixture.fbcdn.net/${id}.jpg`, filename: `${id}.jpg`,
      receipt: { id: `i:asset:/${id}.jpg`, kind: 'image', source: 'page' },
    }, {}, resolve)),
    capturesNow: () => JSON.stringify(Object.fromEntries(Object.entries(session).filter(([key]) => key.startsWith('media_')))),
  };
}
test('a completed first download uses reserved space for its receipt without evicting captures', async () => {
  const h = receiptHarness();
  assert.equal((await h.download()).ok, true);
  assert.equal(h.completed.length, 1);
  assert.equal(h.session.saved_17?.[0]?.id, 'i:asset:/new.jpg');
  assert.equal(h.capturesNow(), h.captures);
  assert.ok(h.session.capture_control_headroom_v1.length >= 128 * 1024);
  assert.equal(h.errors.length, 0);
});
test('simultaneous completed downloads preserve receipts across the same and different tabs at quota', async () => {
  const h = receiptHarness();
  const replies = await Promise.all([h.download(17, 'first'), h.download(17, 'second'), h.download(18, 'third')]);
  assert.equal(replies.every(reply => reply.ok), true);
  assert.equal(h.completed.length, 3);
  assert.deepEqual(h.session.saved_17.map(entry => entry.id), ['i:asset:/first.jpg', 'i:asset:/second.jpg']);
  assert.equal(h.session.saved_18[0].id, 'i:asset:/third.jpg');
  assert.equal(h.capturesNow(), h.captures);
  assert.equal(h.errors.length, 0);
});
const oldReceipts = () => Array.from({ length: 10 }, (_, index) => ({
  id: `i:asset:/old-${index}.jpg`, kind: 'image', source: 'page', savedAt: index + 1,
}));
test('available reserve preserves existing Saved history before sacrificing any old receipt', async () => {
  const saved = oldReceipts(), h = receiptHarness({ saved });
  assert.equal((await h.download()).ok, true);
  assert.deepEqual(h.session.saved_17.slice(0, saved.length), saved);
  assert.equal(h.session.saved_17.at(-1).id, 'i:asset:/new.jpg');
  assert.equal(h.capturesNow(), h.captures);
  assert.equal(h.errors.length, 0);
});
test('an exhausted reserve can still retain the new receipt by compacting old Saved history', async () => {
  const saved = oldReceipts(), h = receiptHarness({ reserveBytes: 0, saved });
  assert.equal((await h.download()).ok, true);
  assert.equal(h.session.saved_17.at(-1).id, 'i:asset:/new.jpg');
  assert.ok(h.session.saved_17.length > 1 && h.session.saved_17.length < saved.length + 1);
  assert.equal(h.capturesNow(), h.captures);
  assert.equal(h.errors.length, 0);
});
test('a completed receipt remains saved when consuming the minimum reserve cannot restore it', async () => {
  const h = receiptHarness({ reserveBytes: 128 * 1024 });
  assert.equal((await h.download()).ok, true);
  assert.equal(h.session.saved_17[0].id, 'i:asset:/new.jpg');
  assert.equal(h.capturesNow(), h.captures);
  assert.equal(h.errors.length, 0);
});
