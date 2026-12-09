// Synthetic diagnostic inputs only; no personal data, network or browser state.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const root = path.join(__dirname, '..');
const files = ['page-hook.js', 'content.js', 'content-recovery.js', 'service-worker.js', 'sidepanel/sidepanel.js', 'offscreen/offscreen.js'];
function section(source, first, after) {
  const start = source.indexOf(first);
  const end = source.indexOf(after, start + first.length);
  assert.ok(start >= 0 && end > start, `Module boundaries: ${first}`);
  return source.slice(start, end);
}
function harness(file, extra = {}) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const printed = [];
  const ctx = vm.createContext({
    URL, Date, Error, console: { error: (...args) => printed.push(args) },
    __esm: spec => { let initialized = false; return () => { if (!initialized) { initialized = true; Object.values(spec)[0](); } }; },
    ...extra,
  });
  vm.runInContext(section(source, '// src/shared/diag-log.ts', '// src/'), ctx);
  ctx.init_diag_log?.();
  return { source, ctx, printed };
}
for (const file of files) {
  test(`${file}: logs omit signed URL queries and identifying paths`, () => {
    const h = harness(file);
    h.ctx.diagLog('synthetic', {
      url: 'https://fixture.fbcdn.net/private/person-alice.mp4?token=TEST_ONLY#fragment',
      src: '/person-alice/photos',
      error: 'Failed at https://www.facebook.com/person-alice/photos?token=TEST_ONLY',
      bytes: 123, ok: true,
    });
    const events = h.ctx.diagLogDrain();
    const text = JSON.stringify(events);
    assert.equal(text.includes('TEST_ONLY'), false);
    assert.equal(text.includes('person-alice'), false);
    assert.equal(text.includes('fixture.fbcdn.net'), true);
    assert.equal(events[0].data.bytes, 123);
    assert.equal(events[0].data.ok, true);
  });
  if (['content.js', 'content-recovery.js', 'service-worker.js', 'sidepanel/sidepanel.js'].includes(file)) {
    test(`${file}: ingress rejects dates that would break diagnostic export`, () => {
      const h = harness(file);
      const raw = [1e100, Infinity, -1, NaN].map(at => ({ at, ctx: 'hook', ev: 'synthetic' }));
      assert.equal(h.ctx.sanitizeDiagEvents(raw).length, 0);
      const valid = h.ctx.sanitizeDiagEvents([{ at: Date.now(), ctx: 'hook', ev: 'synthetic', data: { url: 'https://fixture.fbcdn.net/person-alice?token=TEST_ONLY' } }]);
      assert.equal(valid.length, 1);
      assert.equal(JSON.stringify(valid).includes('TEST_ONLY'), false);
      assert.equal(JSON.stringify(valid).includes('person-alice'), false);
      if (h.ctx.formatDiagEvent) assert.doesNotThrow(() => valid.map(h.ctx.formatDiagEvent));
    });
  }
}

test('worker console errors use the same URL redaction as stored diagnostics', () => {
  const h = harness('service-worker.js');
  h.ctx.diagError('synthetic', new Error('Failed https://fixture.fbcdn.net/person-alice?token=TEST_ONLY'));
  const text = h.printed.flat().map(String).join(' ');
  assert.equal(text.includes('TEST_ONLY'), false);
  assert.equal(text.includes('person-alice'), false);
});

function navigationHarness() {
  let commit;
  const cleared = [];
  const h = harness('service-worker.js', {
    chrome: { webNavigation: { onCommitted: { addListener: callback => { commit = callback; } } }, action: { setBadgeText: async () => {} } },
    tabSurface: new Map(),
    privacyConsent: { enabled: true },
    tabLifecycle: { isDead: () => false, commitDocument() {}, runIfLive: (_id, task) => task() },
    chromeDocumentIdentity: value => value,
    clearTab: async id => { cleared.push(id); },
    isExpectedLifecycleStop: () => false,
    FB_URL: /^https?:\/\/([^/]+\.)?facebook\.com(?:[/?#]|$)/i,
  });
  vm.runInContext(section(h.source, '  function surfaceOf(', '  function gateTab('), h.ctx);
  vm.runInContext(section(h.source, '  function isViewerContinuation(', '  chrome.webNavigation.onBeforeNavigate'), h.ctx);
  h.ctx.mediaSourceFromLocation = () => 'video';
  vm.runInContext(section(h.source, '  chrome.webNavigation.onCommitted.addListener(', '  chrome.webNavigation.onErrorOccurred.addListener('), h.ctx);
  return { ...h, cleared, commit };
}
test('unrelated navigation does not enter diagnostics while exit cleanup remains active', async () => {
  const h = navigationHarness();
  h.commit({ tabId: 8, frameId: 0, documentId: 'synthetic', url: 'https://unrelated.example/private/person-alice?token=TEST_ONLY' });
  await Promise.resolve();
  assert.equal(h.ctx.diagLogDrain().length, 0);
  assert.deepEqual(h.cleared, [8]);
});
test('Facebook navigation records generic origin without profile identifiers', () => {
  const h = navigationHarness();
  h.commit({ tabId: 8, frameId: 0, documentId: 'synthetic', url: 'https://www.facebook.com/person-alice/photos?token=TEST_ONLY' });
  const events = h.ctx.diagLogDrain();
  assert.equal(events.length, 1);
  assert.equal(events[0].ev, 'navCommit');
  assert.equal(JSON.stringify(events).includes('facebook.com'), true);
  assert.equal(JSON.stringify(events).includes('person-alice'), false);
});
for (const file of ['content.js', 'content-recovery.js']) {
  test(`${file}: startup diagnostics do not retain the profile pathname`, () => {
    const h = harness(file, {
      location: { pathname: '/person-alice/photos', href: 'https://www.facebook.com/person-alice/photos' },
      window: { setTimeout: () => 1, addEventListener() {} }, clearTimeout() {},
      createCounterCoalescer: () => ({ drain: () => ({}), add() {} }),
      init_diag() {},
    });
    vm.runInContext(section(h.source, '// src/content/content-diag.ts', '// src/'), h.ctx);
    h.ctx.init_content_diag?.();
    h.ctx.setupDiagChannel({ isDisposed: () => false, send() {}, onTeardown() {} });
    assert.equal(JSON.stringify(h.ctx.diagLogDrain()).includes('person-alice'), false);
  });
}
