// Consent boundaries use synthetic Chrome storage and registration APIs only.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const source = fs.readFileSync(path.join(__dirname, '..', 'service-worker.js'), 'utf8');
function harness(options = {}) {
  const start = source.indexOf('  // src/background/privacy-consent.ts');
  const end = source.indexOf('  // src/background/service-worker.ts', start);
  assert.ok(start >= 0 && end > start, 'consent controller exists');
  const local = { settings: { theme: 'dark' }, panelBackground: 'synthetic', diag_log: ['old'], diag_counters: { old: 1 }, ...(options.local ?? {}) };
  const session = { media_1: ['old'], saved_1: ['old'], dash_dedup_completed_v1: { old: 1 } };
  const calls = [];
  let scripts = options.scripts ?? [];
  let rules = options.rules ?? ['fbcdn_referer'];
  const api = {
    runtime: { id: 'fixture', getURL: part => `chrome-extension://fixture/${part}` },
    storage: {
      local: {
        get: async key => { calls.push('get'); if (options.readFails) throw Error('read'); return { [key]: local[key] }; },
        set: async entries => { calls.push('persist'); if (options.writeFails) throw Error('write'); Object.assign(local, entries); },
        remove: async keys => { calls.push('clear-diag'); for (const key of keys) delete local[key]; },
      },
      session: { clear: async () => { calls.push('clear-session'); for (const key of Object.keys(session)) delete session[key]; } },
    },
    scripting: {
      getRegisteredContentScripts: async () => scripts,
      unregisterContentScripts: async ({ ids }) => { calls.push('unregister'); scripts = scripts.filter(script => !ids.includes(script.id)); },
      registerContentScripts: async entries => { calls.push('register'); if (options.registerFails) throw Error('register'); scripts.push(...entries); },
      updateContentScripts: async entries => { calls.push('update'); scripts = scripts.map(script => entries.find(entry => entry.id === script.id) ?? script); },
    },
    declarativeNetRequest: {
      updateEnabledRulesets: async update => {
        if (update.enableRulesetIds) { calls.push('enable-rules'); if (options.rulesFail) throw Error('rules'); rules = update.enableRulesetIds; }
        else { calls.push('disable-rules'); rules = []; }
      },
    },
  };
  const context = vm.createContext({ chrome: api, Date, Promise, Error });
  vm.runInContext(source.slice(start, end), context);
  const controller = context.createPrivacyConsentController(api);
  return { controller, api, local, session, calls, context, scripts: () => scripts, rules: () => rules };
}
test('fresh installs collect nothing and clear old captures without erasing preferences', async () => {
  const h = harness();
  assert.equal(h.controller.enabled, false);
  assert.equal(await h.controller.ready, false);
  assert.equal(h.scripts().length, 0);
  assert.deepEqual(h.rules(), []);
  assert.deepEqual(h.session, {});
  assert.equal(h.local.diag_log, undefined);
  assert.equal(h.local.diag_counters, undefined);
  assert.equal(h.local.settings.theme, 'dark');
  assert.equal(h.local.panelBackground, 'synthetic');
  assert.equal(h.calls.includes('register'), false);
});
test('acceptance is persisted before scripts and rules can be enabled, once for concurrent clicks', async () => {
  const h = harness();
  const results = await Promise.all([h.controller.accept(), h.controller.accept(), h.controller.accept()]);
  assert.deepEqual(results, [true, true, true]);
  assert.equal(h.controller.enabled, true);
  assert.equal(h.local.privacyConsent.version, 1);
  assert.ok(h.local.privacyConsent.acceptedAt > 0);
  assert.equal(h.calls.filter(call => call === 'persist').length, 1);
  assert.equal(h.calls.filter(call => call === 'register').length, 1);
  assert.ok(h.calls.indexOf('persist') < h.calls.indexOf('register'));
  assert.ok(h.calls.indexOf('register') < h.calls.indexOf('enable-rules'));
  const scripts = h.scripts();
  assert.deepEqual(Array.from(scripts, script => script.id), ['facescrap-content', 'facescrap-hook']);
  for (const script of scripts) {
    assert.equal(script.matches[0], 'https://*.facebook.com/*');
    assert.equal(script.runAt, 'document_start');
    assert.equal(script.persistAcrossSessions, true);
  }
  assert.equal(scripts[1].world, 'MAIN');
});
test('accepting after bootstrap preserves the newly reserved capture headroom and capabilities', async () => {
  const h = harness();
  await h.controller.ready;
  h.session.capture_control_headroom_v1 = 'reserved';
  h.session.caps = { offscreen: true };
  await h.controller.accept();
  assert.equal(h.session.capture_control_headroom_v1, 'reserved');
  assert.deepEqual(h.session.caps, { offscreen: true });
  assert.equal(h.calls.filter(call => call === 'clear-session').length, 1);
});
test('a worker restart restores accepted registration without clearing captures or writing consent again', async () => {
  const h = harness({ local: { privacyConsent: { version: 1, acceptedAt: 1 } }, scripts: [{ id: 'facescrap-content' }, { id: 'facescrap-hook' }] });
  assert.equal(await h.controller.ready, true);
  assert.equal(h.controller.enabled, true);
  assert.ok(h.session.media_1);
  assert.equal(h.calls.includes('persist'), false);
  assert.equal(h.calls.includes('clear-session'), false);
  assert.equal(h.calls.includes('register'), false);
  assert.equal(h.calls.includes('update'), true);
});
for (const consent of [true, { version: 0, acceptedAt: 1 }, { version: 1 }, { version: 1, acceptedAt: Infinity }]) {
  test(`invalid consent cannot keep previously registered scripts: ${JSON.stringify(consent)}`, async () => {
    const h = harness({ local: { privacyConsent: consent }, scripts: [{ id: 'facescrap-content' }, { id: 'facescrap-hook' }] });
    assert.equal(await h.controller.ready, false);
    assert.equal(h.scripts().length, 0);
    assert.deepEqual(h.rules(), []);
  });
}
for (const failure of ['readFails', 'writeFails', 'registerFails', 'rulesFail']) {
  test(`${failure} cannot turn on capture`, async () => {
    const h = harness({ [failure]: true });
    assert.equal(await h.controller.ready, false);
    if (failure !== 'readFails') await assert.rejects(h.controller.accept());
    assert.equal(h.controller.enabled, false);
    assert.equal(h.scripts().length, 0);
    assert.deepEqual(h.rules(), []);
    if (failure === 'writeFails') assert.equal(h.calls.includes('register'), false);
  });
}
test('manifest has no pre-consent content injection or active request rules', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'));
  assert.equal((manifest.content_scripts ?? []).length, 0);
  assert.equal(manifest.declarative_net_request.rule_resources[0].enabled, false);
});

function section(first, after) {
  const start = source.indexOf(first);
  const end = source.indexOf(after, start + first.length);
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end);
}
function dispatcherHarness(consent = { enabled: false, ready: Promise.resolve(false) }) {
  let listener;
  let accepts = 0;
  const handled = [];
  const recovered = [];
  consent.accept ??= async () => { accepts++; consent.enabled = true; return true; };
  const context = vm.createContext({
    chrome: { runtime: { id: 'fixture', getURL: part => `chrome-extension://fixture/${part}`, onMessage: { addListener: cb => { listener = cb; } } } },
    privacyConsent: consent,
    handleConsentedMessage: (message, sender, respond) => { handled.push({ message, sender }); respond({ ok: true }); return true; },
    recoverConsentedContent: async () => { recovered.push(true); },
    gateAllTabs: async () => {},
    diagError() {},
  });
  vm.runInContext(section('  function extensionPageUrl(', '  function createSettingsMessageHandler('), context);
  vm.runInContext(section('  chrome.runtime.onMessage.addListener(', '  var badgeColorReady'), context);
  return { listener, handled, recovered, accepts: () => accepts, ask: (message, sender) => new Promise(resolve => listener(message, sender, resolve)) };
}
const ownPage = { id: 'fixture', url: 'chrome-extension://fixture/sidepanel/sidepanel.html', origin: 'chrome-extension://fixture' };
test('pre-consent dispatcher rejects capture, diagnostic and download work before any handler', async () => {
  const h = dispatcherHarness();
  for (const type of ['MEDIA_FOUND', 'NOW_PLAYING', 'DIAG_REPORT', 'FACEBOOK_THEME', 'FACESCRAP_DOWNLOAD', 'FACESCRAP_REQUEST_PLAYING_DOWNLOAD']) {
    const answer = await h.ask({ type, items: [{ url: 'https://fixture.fbcdn.net/synthetic.mp4' }] }, { tab: { id: 1 } });
    assert.equal(answer.ok, false);
    assert.equal(answer.retryable, false);
  }
  assert.equal(h.handled.length, 0);
});
test('only a verified extension page can accept the disclosure, including a panel opened in a tab', async () => {
  const h = dispatcherHarness();
  for (const sender of [{}, { ...ownPage, id: 'foreign' }, { id: 'fixture', tab: { id: 1 }, url: 'https://www.facebook.com/', origin: 'https://www.facebook.com' }]) {
    const answer = await h.ask({ type: 'FACESCRAP_CONSENT_ACCEPT' }, sender);
    assert.equal(answer.enabled, false);
    assert.match(answer.error, /Unauthorized/);
  }
  assert.equal(h.accepts(), 0);
  const status = await h.ask({ type: 'FACESCRAP_CONSENT_STATUS' }, ownPage);
  assert.equal(status.enabled, false);
  assert.equal(h.accepts(), 0, 'status never accepts consent');
  const accepted = await h.ask({ type: 'FACESCRAP_CONSENT_ACCEPT' }, { ...ownPage, tab: { id: 2 } });
  assert.equal(accepted.enabled, true);
  assert.equal(h.accepts(), 1);
  assert.equal(h.recovered.length, 1);
});
test('first capture at worker wake waits for the stored decision instead of being lost', async () => {
  let release;
  const consent = { enabled: false, ready: new Promise(resolve => { release = resolve; }) };
  const h = dispatcherHarness(consent);
  const pending = h.ask({ type: 'MEDIA_FOUND' }, { tab: { id: 1 } });
  await Promise.resolve();
  assert.equal(h.handled.length, 0);
  consent.enabled = true;
  release(true);
  assert.equal((await pending).ok, true);
  assert.equal(h.handled.length, 1);
});
test('capture requested while storage initialization remains unaccepted fails closed', async () => {
  let release;
  const consent = { enabled: false, ready: new Promise(resolve => { release = resolve; }) };
  const h = dispatcherHarness(consent);
  const pending = h.ask({ type: 'MEDIA_FOUND' }, { tab: { id: 1 } });
  release(false);
  assert.equal((await pending).ok, false);
  assert.equal(h.handled.length, 0);
});
test('passive request and navigation callbacks cannot record anything before consent', () => {
  const callbacks = [];
  const capture = { addListener: callback => callbacks.push(callback) };
  const context = vm.createContext({
    chrome: { webRequest: { onBeforeRequest: capture }, webNavigation: { onBeforeNavigate: capture, onCommitted: capture, onErrorOccurred: capture } },
    privacyConsent: { enabled: false },
  });
  vm.runInContext(section('  chrome.webRequest.onBeforeRequest.addListener(', '  function isViewerContinuation('), context);
  vm.runInContext(section('  chrome.webNavigation.onBeforeNavigate.addListener(', '  function handleConsentedMessage('), context);
  assert.equal(callbacks.length, 4);
  for (const callback of callbacks) assert.doesNotThrow(() => callback({ tabId: 1, frameId: 0, type: 'media', url: 'https://fixture.fbcdn.net/synthetic.mp4' }));
});
function startupHarness(consent, tabs = [{ id: 5, url: 'https://www.facebook.com/reel/123' }]) {
  let request;
  let message;
  const captured = [];
  const tabSurface = new Map();
  const quiet = async () => {};
  const context = vm.createContext({
    URL, Promise,
    chrome: {
      action: { enable: quiet, disable: quiet, setTitle: quiet },
      tabs: { query: async () => tabs },
      runtime: { id: 'fixture', getURL: part => `chrome-extension://fixture/${part}`, onStartup: { addListener() {} }, onInstalled: { addListener() {} }, onMessage: { addListener: cb => { message = cb; } } },
      webRequest: { onBeforeRequest: { addListener: cb => { request = cb; } } },
    },
    privacyConsent: consent, tabSurface, hasSidePanel: () => false,
    FB_URL: /^https:\/\/([^/]+\.)?facebook\.com(?:[/?#]|$)/i,
    mediaSourceFromLocation: pathname => pathname.startsWith('/reel/') ? 'reel' : 'page',
    DASH_BYTE_RANGE_RE: /bytestart=/, bumpRecent() {}, firstNetworkTrack: () => true, pairNetworkDash: (tabId, item) => [item],
    classifyNetworkRequest: (url, at, source) => ({ url, kind: 'video', source }),
    tabLifecycle: { isDead: () => false, runIfLive: async (tabId, write) => write() },
    addMedia: async (tabId, batch) => { captured.push(...batch); return captured.length; },
    setBadge: quiet, chromeDocumentIdentity: () => undefined, diagBump() {}, diagLog() {}, diagError() {}, redactUrl: url => url,
    handleConsentedMessage: () => true, recoverConsentedContent: quiet,
  });
  vm.runInContext(section('  function surfaceOf(', '  chrome.tabs.onActivated.addListener('), context);
  vm.runInContext(section('  chrome.webRequest.onBeforeRequest.addListener(', '  function isViewerContinuation('), context);
  vm.runInContext(section('  function extensionPageUrl(', '  function createSettingsMessageHandler('), context);
  vm.runInContext(section('  chrome.runtime.onMessage.addListener(', '  var badgeColorReady'), context);
  return {
    captured, tabSurface,
    request: () => request({ tabId: 5, frameId: 0, type: 'media', url: 'https://fixture.fbcdn.net/synthetic.mp4' }),
    ask: msg => new Promise(resolve => message(msg, ownPage, resolve)),
  };
}
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve)); };
function pendingConsent() {
  let release;
  const consent = { enabled: false, ready: new Promise(resolve => { release = resolve; }) };
  return { consent, ready: enabled => { consent.enabled = enabled; release(enabled); } };
}
test('a network request that wakes the worker is captured once consent loads enabled', async () => {
  const { consent, ready } = pendingConsent();
  const h = startupHarness(consent);
  h.request();
  await settle();
  assert.equal(h.captured.length, 0);
  ready(true);
  await settle();
  assert.equal(h.captured.length, 1);
});
test('a network request that wakes the worker is dropped when consent loads disabled', async () => {
  const { consent, ready } = pendingConsent();
  const h = startupHarness(consent);
  h.request();
  ready(false);
  await settle();
  assert.equal(h.captured.length, 0);
  assert.equal(h.tabSurface.size, 0);
});
test('a deferred network capture is labelled with the surface of its already-open tab', async () => {
  const { consent, ready } = pendingConsent();
  const h = startupHarness(consent);
  h.request();
  ready(true);
  await settle();
  assert.equal(h.captured[0]?.source, 'reel');
});
test('accepting consent records the surface of already-open Facebook tabs', async () => {
  const consent = { enabled: false, ready: Promise.resolve(false), accept: async () => { consent.enabled = true; return true; } };
  const h = startupHarness(consent);
  await settle();
  assert.equal(h.tabSurface.size, 0);
  assert.equal((await h.ask({ type: 'FACESCRAP_CONSENT_ACCEPT' })).enabled, true);
  assert.equal(h.tabSurface.get(5), 'reel');
});
test('diagnostic observer does not persist data until detection is enabled', async () => {
  let dependencies;
  const writes = [];
  const consent = { enabled: false };
  const context = vm.createContext({
    privacyConsent: consent, setDiagContext() {},
    createDiagObserver: deps => { dependencies = deps; },
    addDiagCounters: async value => { writes.push(value); }, addDiagEvents: async value => { writes.push(value); },
    diagDrain() {}, diagLogDrain() {},
  });
  vm.runInContext(section('  setDiagContext("worker");', '  var workerScope'), context);
  await dependencies.write({ synthetic: 1 });
  await dependencies.writeEvents([{ synthetic: 1 }]);
  assert.equal(writes.length, 0);
  consent.enabled = true;
  await dependencies.write({ synthetic: 1 });
  await dependencies.writeEvents([{ synthetic: 1 }]);
  assert.equal(writes.length, 2);
});
test('mux progress at worker wake waits for consent and cannot be relayed while disabled', async () => {
  const relayed = [];
  const consent = { enabled: false, ready: Promise.resolve(false) };
  const context = vm.createContext({
    privacyConsent: consent,
    chrome: { runtime: { sendMessage: async payload => { relayed.push(payload); } } },
  });
  vm.runInContext(section('  function reportMuxProgress(', '  var dashChain'), context);
  context.reportMuxProgress({ bytes: 1, key: 'first', tabId: 1 });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(relayed.length, 0);
  let release;
  consent.ready = new Promise(resolve => { release = resolve; });
  context.reportMuxProgress({ bytes: 2, key: 'second', tabId: 2 });
  consent.enabled = true;
  release(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(relayed.length, 1);
  assert.equal(relayed[0].bytes, 2);
  assert.equal(relayed[0].key, 'second');
  assert.equal(relayed[0].tabId, 2);
});
test('content recovery does not query or inject before consent and coalesces concurrent accepted requests', async () => {
  const consent = { enabled: false, ready: Promise.resolve(false) };
  let recoveries = 0;
  let finish;
  const context = vm.createContext({
    privacyConsent: consent, captureStorageReady: Promise.resolve(),
    contentScriptRecovery: { recover: async () => { recoveries++; await new Promise(resolve => { finish = resolve; }); } },
  });
  vm.runInContext(section('  var contentRecoveryFlight = null;', '  chrome.runtime.onInstalled.addListener('), context);
  await context.recoverConsentedContent();
  assert.equal(recoveries, 0);
  consent.enabled = true;
  const first = context.recoverConsentedContent();
  const second = context.recoverConsentedContent();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(recoveries, 1);
  finish();
  await Promise.all([first, second]);
});
