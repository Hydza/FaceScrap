// Exercise panel setting requests and storage notifications against the shipped code.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const source = fs.readFileSync(path.join(__dirname, '..', 'sidepanel/sidepanel.js'), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
function section(first, after) {
  const start = source.indexOf(first);
  const end = source.indexOf(after, start + first.length);
  assert.ok(start >= 0 && end > start, `Compiled boundaries: ${first}`);
  return source.slice(start, end);
}
function harness({ eventBeforeAck = true, failFirst = false } = {}) {
  let persisted, storageListener, attempts = 0;
  const errors = [], painted = [];
  const ctx = vm.createContext({
    URL, URLSearchParams, TextEncoder, Date, atob, btoa,
    console: { error: (...args) => errors.push(args) },
    location: { href: 'chrome-extension://fixture/sidepanel/sidepanel.html' },
    LANG_KEY: 'lang', getLang: () => 'en', setLang() {}, localize() {},
    applyEffectiveTheme: async () => {},
    reflectSettings: settings => painted.push({ subfolder: settings.subfolder, videosOnly: settings.videosOnly }),
    applyAppearance() {}, render: async () => {},
    chrome: {
      runtime: {
        getURL: value => 'chrome-extension://fixture/' + value,
        sendMessage: async message => {
          await ctx.settingsPatchWriter(message.patch);
          return { ok: true };
        },
      },
      storage: { local: {
        get: async () => ({ settings: structuredClone(persisted) }),
        set: async values => {
          if (++attempts === 1 && failFirst) throw new Error('Synthetic write failure');
          const oldValue = persisted;
          persisted = structuredClone(values.settings);
          const changes = { settings: { oldValue, newValue: structuredClone(persisted) } };
          if (eventBeforeAck) {
            storageListener(changes);
            await tick();
          } else {
            setImmediate(() => storageListener(changes));
          }
        },
        onChanged: { addListener: callback => { storageListener = callback; } },
      } },
    },
  });
  vm.runInContext([
    section('  // src/shared/appearance.ts', '  // src/shared/download-naming.ts'),
    section('  async function chooseLang(choice)', '  function videoOptionsContext(tid)'),
    section('      chrome.storage.local.onChanged.addListener', '      let activationRevision'),
  ].join('\n'), ctx);
  ctx.settings = ctx.normalizeSettings({});
  persisted = structuredClone(ctx.settings);
  return { ctx, errors, painted, persisted: () => persisted };
}

for (const eventBeforeAck of [true, false]) {
  test(`overlapping settings preserve both changes with storage events ${eventBeforeAck ? 'before' : 'after'} the response`, async () => {
    const h = harness({ eventBeforeAck });
    await Promise.all([h.ctx.applySetting({ subfolder: false }), h.ctx.applySetting({ videosOnly: true })]);
    await tick();
    assert.equal(h.persisted().subfolder, false);
    assert.equal(h.persisted().videosOnly, true);
    assert.equal(h.ctx.settings.subfolder, false);
    assert.equal(h.ctx.settings.videosOnly, true);
    assert.deepEqual(h.painted.at(-1), { subfolder: false, videosOnly: true });
    assert.equal(h.errors.length, 0);
  });
}

test('a failed setting write does not block or undo the following change', async () => {
  const h = harness({ failFirst: true });
  await Promise.all([h.ctx.applySetting({ subfolder: false }), h.ctx.applySetting({ videosOnly: true })]);
  assert.equal(h.persisted().subfolder, true);
  assert.equal(h.ctx.settings.subfolder, true);
  assert.equal(h.persisted().videosOnly, true);
  assert.equal(h.ctx.settings.videosOnly, true);
  assert.equal(h.errors.length, 1);
});
