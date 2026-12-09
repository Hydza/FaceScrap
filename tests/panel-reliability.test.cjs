// Run the shipped render/download coordinator with deferred local responses.
// No browser, Facebook requests or actual downloads are involved.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const source = fs.readFileSync(path.join(__dirname, '..', 'sidepanel', 'sidepanel.js'), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
function section(first, after) {
  const start = source.indexOf(first), end = source.indexOf(after, start + first.length);
  assert.ok(start >= 0 && end > start, first);
  return source.slice(start, end);
}
function harness() {
  const state = { items: [], saved: [] }, paints = [], writes = [], nodes = new Map();
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, {
      hidden: false, value: '', dataset: {}, attributes: new Map(),
      set textContent(value) { this.text = value; writes.push({ id, value }); },
      get textContent() { return this.text ?? ''; },
      classList: { toggle() {} },
      appendChild() {}, querySelector() { return null; }, querySelectorAll() { return []; },
      setAttribute(name, value) { this.attributes.set(name, String(value)); },
      getAttribute(name) { return this.attributes.get(name) ?? null; },
      removeAttribute(name) { this.attributes.delete(name); },
    });
    return nodes.get(id);
  };
  const ctx = vm.createContext({
    URL, URLSearchParams, TextEncoder, atob, btoa, Date, console,
    DEFAULT_SETTINGS: { listOrder: 'newest', videosOnly: false, minResolution: 0,
      directDownload: false, defaultQuality: 'highest', subfolder: true },
    chrome: { runtime: { getURL: value => value, onMessage: { addListener() {} } } },
    document: { documentElement: { dataset: {} }, getElementById: node }, window: {},
    getMedia: async () => state.items, getSaved: async () => state.saved,
    selectPlaying: async () => [], getGroupCover: () => undefined,
    getLang: () => 'en', t: value => value, fmt: key => key,
    isResolutionPickerOpen: () => false,
    paintNow: now => paints.push({ now }),
    renderCard: card => { paints.push({ card }); return {}; },
    restoreKeyCursor() {}, schedulePlayPositions() {},
  });
  vm.runInContext([
    section('  // src/shared/media-id.ts', '  // src/shared/appearance.ts'),
    section('  // src/shared/download-naming.ts', '  // src/shared/i18n.ts'),
    section('  // src/sidepanel/tab-state.ts', '  // src/shared/download-settlement.ts'),
    section('  // src/sidepanel/card-view.ts', '  function paintCardPicked('),
    section('  // src/sidepanel/sidepanel.ts', '  setDiagContext("panel");'),
  ].join('\n'), ctx);
  ctx.tabId = 5;
  ctx.view = 'library';
  return { ctx, state, paints, writes, node,
    photo: identity => ctx.makeItem(`https://fixture.fbcdn.net/${identity}.jpg`, 'image', 'page', 'dom', Date.now()) };
}

for (const boundary of ['media read', 'playing read']) {
  test(`switching tabs during a pending ${boundary} cannot erase the new tab selection`, async () => {
    const h = harness(), pending = deferred();
    const old = h.photo('11111'), current = h.photo('22222');
    h.state.items = [old];
    if (boundary === 'media read') {
      h.ctx.getMedia = async tid => tid === 5 ? pending.promise : h.state.items;
    } else {
      h.ctx.selectPlaying = async tid => tid === 5 ? pending.promise : [];
    }
    const first = h.ctx.render();
    await tick();
    h.ctx.setTrackedTab(6);
    h.state.items = [current];
    h.ctx.selected.add(h.ctx.itemCardId(current.id));
    await h.ctx.render();
    pending.resolve(boundary === 'media read' ? [old] : []);
    await first;
    await tick();
    assert.equal(h.ctx.selected.has(h.ctx.itemCardId(current.id)), true, 'obsolete media must not prune current picks');
    assert.deepEqual(h.paints.map(paint => paint.card?.target?.id), [current.id], 'old tab is never painted');
    assert.equal(h.ctx.visibleCards[0].target.id, current.id);
  });
}

test('clearing a tab while playback state is pending cannot revive its previous capture', async () => {
  const h = harness(), pending = deferred();
  const old = h.photo('11111');
  h.state.items = [old];
  h.ctx.selectPlaying = async () => pending.promise;
  const first = h.ctx.render();
  await tick();
  h.ctx.pruneTabState(5);
  h.state.items = [];
  h.ctx.selectPlaying = async () => [];
  await h.ctx.render();
  pending.resolve([]);
  await first;
  await tick();
  assert.equal(h.paints.length, 0, 'reset capture is never rendered again');
  assert.equal(h.ctx.visibleCards.length, 0);
});

test('changing to Saved during a Library read never paints a false empty Saved view', async () => {
  const h = harness(), pending = deferred();
  const photo = h.photo('11111');
  h.state.items = [photo];
  h.state.saved = [h.ctx.savedEntryForItem(h.ctx.itemCardId(photo.id), photo)];
  let firstRead = true;
  h.ctx.getMedia = async () => {
    if (firstRead) { firstRead = false; return pending.promise; }
    return h.state.items;
  };
  const first = h.ctx.render();
  h.ctx.view = 'saved';
  await h.ctx.render();
  pending.resolve([photo]);
  await first;
  await tick();
  assert.equal(h.writes.some(write => write.id === 'grid-empty-title' && write.value === 'savedEmptyTitle'), false);
  assert.equal(h.paints.length, 1);
  assert.equal(h.ctx.visibleCards[0].id, h.state.saved[0].id);
});

for (const result of [null, 'Synthetic download failure']) {
  test(`bulk settlement on another tab refreshes the quiet Library (${result === null ? 'success' : 'failure'})`, async () => {
    const h = harness(), pending = deferred();
    const old = h.photo('11111'), current = h.photo('22222');
    h.state.items = [old];
    await h.ctx.render();
    h.ctx.selected.add(h.ctx.itemCardId(old.id));
    h.ctx.downloadOne = async () => pending.promise;
    const bulk = h.ctx.runBulk();
    h.ctx.setTrackedTab(6);
    h.state.items = [current];
    h.ctx.selected.clear();
    h.ctx.selected.add(h.ctx.itemCardId(current.id));
    h.ctx.invalidateRenderCache();
    await h.ctx.render();
    assert.equal(h.node('now-live-text').textContent, 'statusQueueOne');
    pending.resolve(result);
    await bulk;
    assert.equal(h.node('now-live-text').textContent, 'statusWatching', 'settled old-tab work must release current status');
    assert.equal(h.ctx.selected.has(h.ctx.itemCardId(current.id)), true);
    assert.equal(h.ctx.failReason.has(h.ctx.tabKey(6, h.ctx.itemCardId(current.id))), false);
    assert.equal(h.ctx.failReason.has(h.ctx.tabKey(5, h.ctx.itemCardId(old.id))), result !== null);
  });
}
