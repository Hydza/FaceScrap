// Multiple extension-page callers, one serialized storage broker, actual panel handlers.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const source = fs.readFileSync(path.join(__dirname, '..', 'sidepanel/sidepanel.js'), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
function section(first, after) {
  const start = source.indexOf(first), end = source.indexOf(after, start + first.length);
  assert.ok(start >= 0 && end > start, first);
  return source.slice(start, end);
}
function harness({ eventsBeforeAck = true, failSubfolder = false } = {}) {
  let persisted, writer;
  const listeners = [], panels = [];
  function notify(oldValue) {
    const event = { settings: { oldValue, newValue: structuredClone(persisted) } };
    for (const listener of listeners) listener(event);
  }
  const storage = {
    get: async () => ({ settings: structuredClone(persisted) }),
    set: async values => {
      const oldValue = persisted;
      persisted = structuredClone(values.settings);
      if (eventsBeforeAck) { await tick(); notify(oldValue); await tick(); }
      else setImmediate(() => notify(oldValue));
    },
  };
  function panel() {
    let holdNext = false, release;
    const errors = [], paints = [];
    const ctx = vm.createContext({
      URL, URLSearchParams, TextEncoder, Date, atob, btoa,
      console: { error: (...args) => errors.push(args) },
      location: { href: 'chrome-extension://fixture/sidepanel/sidepanel.html' },
      LANG_KEY: 'lang', getLang: () => 'en', setLang() {}, localize() {},
      applyEffectiveTheme: async () => {},
      reflectSettings: settings => paints.push(structuredClone(settings)),
      applyAppearance() {}, render: async () => {}, fileExtensionFor: () => 'mp4',
      chrome: { storage: { local: {
        ...storage,
        get: async () => {
          const result = { settings: structuredClone(persisted) };
          if (holdNext) {
            holdNext = false;
            await new Promise(resolve => { release = resolve; });
          }
          return result;
        },
        onChanged: { addListener: listener => listeners.push(listener) },
      } }, runtime: {
        getURL: value => 'chrome-extension://fixture/' + value,
        sendMessage: async message => {
          if (failSubfolder && 'subfolder' in message.patch) {
            await tick(); await tick(); await tick();
            throw new Error('Synthetic rejected settings update');
          }
          await writer(message.patch);
          return { ok: true };
        },
      } },
    });
    vm.runInContext([
      section('  // src/shared/appearance.ts', '  // src/shared/download-naming.ts'),
      section('  function downloadFilename(', '  function savedEntryForItem('),
      section('  async function chooseLang(choice)', '  function videoOptionsContext(tid)'),
      section('      chrome.storage.local.onChanged.addListener', '      let activationRevision'),
    ].join('\n'), ctx);
    ctx.settings = ctx.normalizeSettings({});
    const result = { ctx, errors, paints, holdNextRead: () => { holdNext = true; }, releaseRead: () => release() };
    panels.push(result);
    return result;
  }
  const first = panel(), second = panel();
  persisted = structuredClone(first.ctx.settings);
  writer = first.ctx.createSettingsPatchWriter(storage);
  return {
    first, second, panels,
    saved: () => persisted,
    external: patch => {
      const oldValue = persisted;
      persisted = patch == null ? undefined : structuredClone(first.ctx.applyPatch(persisted, patch));
      notify(oldValue);
    },
  };
}
function assertConverged(h) {
  for (const panel of h.panels) {
    assert.deepEqual(structuredClone(panel.ctx.settings), h.saved());
    assert.deepEqual(panel.paints.at(-1), h.saved());
  }
}
for (const eventsBeforeAck of [true, false]) {
  test(`two panels preserve unrelated concurrent preferences with events ${eventsBeforeAck ? 'before' : 'after'} ACK`, async () => {
    const h = harness({ eventsBeforeAck });
    await Promise.all([h.first.ctx.applySetting({ subfolder: false }), h.second.ctx.applySetting({ videosOnly: true })]);
    await tick(); await tick();
    assert.equal(h.saved().subfolder, false);
    assert.equal(h.saved().videosOnly, true);
    assertConverged(h);
    const filename = h.second.ctx.downloadFilename({ id: 'clip', addedAt: 1, source: 'video' }, h.second.ctx.settings);
    assert.equal(filename.startsWith('FaceScrap/'), false, 'actual download naming uses the saved destination');
  });
}
test('the last serialized write wins for the same preference in both panels', async () => {
  const h = harness();
  await Promise.all([h.first.ctx.applySetting({ subfolder: false }), h.second.ctx.applySetting({ subfolder: true })]);
  await tick();
  assert.equal(h.saved().subfolder, true);
  assertConverged(h);
});
test('a rejected local change does not undo a successful change from another panel', async () => {
  const h = harness({ failSubfolder: true });
  await Promise.all([h.first.ctx.applySetting({ subfolder: false }), h.second.ctx.applySetting({ videosOnly: true })]);
  await tick();
  assert.equal(h.saved().subfolder, true);
  assert.equal(h.saved().videosOnly, true);
  assert.equal(h.first.errors.length, 1);
  assertConverged(h);
});
test('a delayed older storage read cannot overwrite a newer settings notification', async () => {
  const h = harness();
  h.first.holdNextRead();
  h.external({ subfolder: false });
  await tick();
  h.external({ videosOnly: true });
  await tick();
  h.first.releaseRead();
  await tick();
  assertConverged(h);
});
test('deleting stored settings resets both open panels to defaults', async () => {
  const h = harness();
  h.external({ subfolder: false, videosOnly: true });
  await tick();
  h.external(null);
  await tick();
  for (const panel of h.panels) {
    assert.equal(panel.ctx.settings.subfolder, true);
    assert.equal(panel.ctx.settings.videosOnly, false);
  }
});
test('returning to the currently displayed value cancels an older pending read', async () => {
  const h = harness();
  h.first.holdNextRead();
  h.external({ subfolder: false });
  await tick();
  h.external({ subfolder: true });
  await tick();
  h.first.releaseRead();
  await tick();
  assertConverged(h);
});
