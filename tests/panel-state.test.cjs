// Exercise the shipped panel render coordinator with local storage fixtures.
// View painters are recorded at their boundary; no browser, network or downloads.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const source = fs.readFileSync(path.join(__dirname, '..', 'sidepanel', 'sidepanel.js'), 'utf8');
function section(first, after) {
  const start = source.indexOf(first);
  const end = source.indexOf(after, start + first.length);
  assert.ok(start >= 0 && end > start, `Compiled boundaries: ${first}`);
  return source.slice(start, end);
}
function harness() {
  const state = { items: [], saved: [], playing: new Set() };
  const nowPaints = [];
  const cardPaints = [];
  const formatCalls = [];
  const nodes = new Map();
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, {
      hidden: false, textContent: '', value: '', dataset: {}, attributes: new Map(),
      classList: { toggle() {} },
      appendChild() {}, querySelector() { return null; }, querySelectorAll() { return []; },
      setAttribute(name, value) { this.attributes.set(name, String(value)); },
      getAttribute(name) { return this.attributes.get(name) ?? null; },
      removeAttribute(name) { this.attributes.delete(name); },
    });
    return nodes.get(id);
  };
  const filters = Object.fromEntries(['all', 'video', 'image'].map(filter => {
    const button = node(`filter-${filter}`);
    button.dataset.filter = filter;
    button.querySelector = selector => selector === '.filter-count' ? node(`filter-count-${filter}`) : null;
    return [filter, button];
  }));
  node('filters').querySelectorAll = selector => selector === '[data-filter]' ? Object.values(filters) : [];
  const ctx = vm.createContext({
    URL, URLSearchParams, TextEncoder, atob, btoa, Date, console,
    DEFAULT_SETTINGS: {
      listOrder: 'newest', videosOnly: false, minResolution: 0,
      directDownload: false, defaultQuality: 'highest', subfolder: true,
    },
    chrome: { runtime: { getURL: value => value, onMessage: { addListener() {} } } },
    document: { documentElement: { dataset: {} }, getElementById: node },
    window: {},
    getMedia: async () => state.items,
    getSaved: async () => state.saved,
    selectPlaying: async (_tid, items) => items.filter(item => state.playing.has(item.id)),
    getGroupCover: () => undefined,
    getLang: () => 'en', t: value => value,
    fmt: (key, values) => { formatCalls.push({ key, values }); return key; },
    isResolutionPickerOpen: () => false,
    paintNow: (now, controls) => nowPaints.push({ now, controls }),
    renderCard: (card, controls) => { cardPaints.push({ card, controls }); return {}; },
    restoreKeyCursor() {}, schedulePlayPositions() {},
  });
  const modules = [
    section('  // src/shared/media-id.ts', '  // src/shared/appearance.ts'),
    section('  // src/shared/download-naming.ts', '  // src/shared/i18n.ts'),
    section('  // src/sidepanel/tab-state.ts', '  // src/shared/download-settlement.ts'),
    section('  // src/sidepanel/card-view.ts', '  function paintCardPicked('),
    section('  // src/sidepanel/sidepanel.ts', '  setDiagContext("panel");'),
  ];
  vm.runInContext(modules.join('\n'), ctx);
  ctx.tabId = 5;
  return { state, ctx, nodes, filters, formatCalls, nowPaints, cardPaints,
    counts: () => Object.fromEntries(Object.entries(filters).map(([filter, button]) => [filter, Number(button.querySelector('.filter-count').textContent)])),
    render: () => ctx.render() };
}
function photo(h) {
  return h.ctx.makeItem('https://fixture.fbcdn.net/12345.jpg', 'image', 'page', 'dom', Date.now());
}
function video(h, height = 1080, identity = '12345') {
  const efg = Buffer.from(JSON.stringify({ video_id: identity })).toString('base64');
  return {
    ...h.ctx.makeItem(`https://fixture.fbcdn.net/track${identity}-${height}.mp4?efg=${efg}`, 'video', 'page', 'graphql', Date.now()),
    width: height * 16 / 9, height, durationSec: 60,
  };
}
function receiptFor(h, item) {
  return h.ctx.savedEntryForItem(h.ctx.videoCardId(h.ctx.videoGroupKey(item)), item);
}

test('Now updates its destination after changing subfolder with unchanged media', async () => {
  const h = harness();
  const image = photo(h);
  h.state.items = [image];
  h.state.playing.add(image.id);
  await h.render();
  assert.equal(h.nowPaints.at(-1).controls.subfolder, true);
  h.ctx.settings.subfolder = false;
  await h.render();
  assert.equal(h.nowPaints.at(-1).controls.subfolder, false);
});

test('Saved preserves receipt resolution when a different live quality is available', async () => {
  const h = harness();
  const current = video(h, 1080);
  const receipt = receiptFor(h, video(h, 720));
  h.state.items = [current];
  h.state.saved = [receipt];
  h.ctx.view = 'saved';
  await h.render();
  const card = h.cardPaints.at(-1).card;
  assert.equal(card.resLabel, '720p');
  assert.equal(card.availableResLabel, '1080p');
  assert.equal(card.target.height, 1080);
  assert.equal(card.stale, false);
});

test('Saved does not add a conflicting quality label when current and saved match', async () => {
  const h = harness();
  const current = video(h, 720);
  h.state.items = [current];
  h.state.saved = [receiptFor(h, current)];
  h.ctx.view = 'saved';
  await h.render();
  const card = h.cardPaints.at(-1).card;
  assert.equal(card.resLabel, '720p');
  assert.equal(card.availableResLabel, undefined);
  assert.equal(card.target.height, 720);
});

test('Saved preserves receipt metadata after the live capture expires', async () => {
  const h = harness();
  const receipt = receiptFor(h, video(h, 720));
  h.state.saved = [receipt];
  h.ctx.view = 'saved';
  await h.render();
  const card = h.cardPaints.at(-1).card;
  assert.equal(card.resLabel, '720p');
  assert.equal(card.durationSec, receipt.durationSec);
  assert.equal(card.target, undefined);
  assert.equal(card.stale, true);
});

test('Saved repaints a replaced receipt even when its ID is unchanged', async () => {
  const h = harness();
  const original = receiptFor(h, video(h, 720));
  h.state.saved = [original];
  h.ctx.view = 'saved';
  await h.render();
  assert.equal(h.cardPaints.at(-1).card.resLabel, '720p');
  h.state.saved = [{ ...original, savedAt: original.savedAt + 1, resLabel: '1080p' }];
  await h.render();
  assert.equal(h.cardPaints.at(-1).card.resLabel, '1080p');
});

test('A bulk download updates the status immediately on a quiet Library', async () => {
  const h = harness();
  const image = photo(h);
  h.state.items = [image];
  h.ctx.view = 'library';
  h.ctx.selected.add(h.ctx.itemCardId(image.id));
  await h.render();
  const status = h.ctx.document.getElementById('now-live-text');
  assert.equal(status.textContent, 'statusWatching');
  let finishDownload;
  h.ctx.downloadOne = () => new Promise(resolve => { finishDownload = resolve; });
  const running = h.ctx.runBulk();
  try {
    assert.equal(h.ctx.bulkRunning, true);
    assert.equal(h.ctx.queueRemaining, 1);
    assert.equal(status.textContent, 'statusQueueOne');
  } finally {
    finishDownload(null);
    await running;
  }
});

test('Now downloads with audio that arrives after the video capture', async () => {
  const h = harness();
  const initial = { ...video(h), dash: true };
  h.state.items = [initial];
  h.state.playing.add(initial.id);
  await h.render();
  const enriched = { ...initial, audioUrl: 'https://fixture.fbcdn.net/audio.m4a?oe=7FFFFFFF' };
  h.state.items = [enriched];
  await h.render();
  const shown = h.nowPaints.at(-1).now;
  const downloads = [];
  h.ctx.downloadOne = async (_tid, item) => { downloads.push(item); return null; };
  await h.ctx.downloadCard(shown.id, shown.options[0]);
  assert.equal(downloads[0].audioUrl, enriched.audioUrl);
});

test('Now downloads with a renewed audio link when the video URL is unchanged', async () => {
  const h = harness();
  const initial = { ...video(h), dash: true, audioUrl: 'https://fixture.fbcdn.net/audio.m4a?oe=00000001&oh=OLD' };
  h.state.items = [initial];
  h.state.playing.add(initial.id);
  await h.render();
  const renewed = { ...initial, audioUrl: 'https://fixture.fbcdn.net/audio.m4a?oe=7FFFFFFF&oh=NEW' };
  h.state.items = [renewed];
  await h.render();
  const shown = h.nowPaints.at(-1).now;
  const downloads = [];
  h.ctx.downloadOne = async (_tid, item) => { downloads.push(item); return null; };
  await h.ctx.downloadCard(shown.id, shown.options[0]);
  assert.equal(downloads[0].audioUrl, renewed.audioUrl);
});

test('Now updates the audio availability when a capture becomes a separate video track', async () => {
  const h = harness();
  const initial = video(h);
  h.state.items = [initial];
  h.state.playing.add(initial.id);
  await h.render();
  h.state.items = [{ ...initial, dash: true }];
  await h.render();
  assert.equal(h.ctx.willHaveAudio(h.nowPaints.at(-1).now.options[0]), false);
});

test('Library search changes repaint an unchanged capture and clearing restores all cards', async () => {
  const h = harness();
  const image = photo(h);
  const clip = video(h);
  h.state.items = [image, clip];
  h.ctx.view = 'library';
  await h.render();
  assert.equal(h.ctx.visibleCards.length, 2);
  const initialPaints = h.cardPaints.length;
  h.ctx.mediaQuery = 'track';
  await h.render();
  assert.equal(h.ctx.visibleCards.length, 1);
  assert.equal(h.ctx.visibleCards[0].kind, 'video');
  assert.equal(h.cardPaints.length, initialPaints + 1, 'query must invalidate both render caches');
  h.ctx.mediaQuery = '';
  await h.render();
  assert.equal(h.ctx.visibleCards.length, 2);
});

test('Library no-match search has its own empty state and a reachable reset', async () => {
  const h = harness();
  h.state.items = [photo(h)];
  h.ctx.view = 'library';
  h.ctx.mediaQuery = 'nothing-matches-this';
  await h.render();
  assert.equal(h.ctx.visibleCards.length, 0);
  assert.equal(h.ctx.document.getElementById('grid-empty').hidden, false);
  assert.notEqual(h.ctx.document.getElementById('grid-empty-title').textContent, 'libraryEmptyTitle');
  assert.equal(h.ctx.document.getElementById('grid-reset').hidden, false);
});

test('Saved search includes receipt metadata after the live capture expires', async () => {
  const h = harness();
  h.state.saved = [receiptFor(h, video(h, 720))];
  h.ctx.view = 'saved';
  h.ctx.mediaQuery = '720p';
  await h.render();
  assert.equal(h.ctx.visibleCards.length, 1);
  assert.equal(h.ctx.visibleCards[0].stale, true);
  h.ctx.mediaQuery = '1080p';
  await h.render();
  assert.equal(h.ctx.visibleCards.length, 0);
});

test('Hidden selection stays explicit and clearable even when the query has zero results', async () => {
  const h = harness();
  const image = photo(h);
  h.state.items = [image];
  h.ctx.view = 'library';
  h.ctx.selected.add(h.ctx.itemCardId(image.id));
  await h.render();
  h.ctx.mediaQuery = 'no-results';
  await h.render();
  assert.equal(h.ctx.visibleCards.length, 0);
  assert.equal(h.ctx.selected.size, 1, 'filtering preserves the selection');
  assert.equal(h.ctx.document.getElementById('tray').hidden, false);
  assert.equal(h.ctx.document.getElementById('tray-hidden').hidden, false);
  assert.equal(h.ctx.document.getElementById('clear-picks').hidden, false);
  const html = fs.readFileSync(path.join(__dirname, '..', 'sidepanel', 'sidepanel.html'), 'utf8');
  assert.match(html.match(/<button\b[^>]*\bid="bulk-dl"[^>]*>/)?.[0] ?? '', /aria-describedby="[^"]*\btray-hidden\b/);
  const downloads = [];
  h.ctx.downloadOne = async (_tid, item) => { downloads.push(item.id); return null; };
  await h.ctx.runBulk();
  assert.deepEqual(downloads, [image.id], 'the announced retained selection is the bulk queue');
  assert.equal(h.ctx.selected.size, 0);
});

test('Saved retains Library picks with an explicit accessible tray even with zero Saved results', async () => {
  const h = harness();
  const image = photo(h);
  h.state.items = [image];
  h.ctx.selected.add(h.ctx.itemCardId(image.id));
  h.ctx.view = 'saved';
  await h.render();
  assert.equal(h.ctx.visibleCards.length, 0);
  assert.equal(h.ctx.document.getElementById('tray').hidden, false);
  assert.equal(h.ctx.document.getElementById('tray-count').textContent, 'selectedCountOne');
  assert.equal(h.ctx.document.getElementById('tray-hidden').hidden, false);
  assert.equal(h.ctx.document.getElementById('tray-hidden').textContent, 'hiddenSelectedOne');
  assert.equal(h.ctx.document.getElementById('clear-picks').hidden, false);
  assert.equal(h.ctx.selected.size, 1);
});

test('Quick ordering uses persisted order as default and resolution as an explicit override', async () => {
  const h = harness();
  const low = { ...video(h, 720, '11111'), addedAt: 30 };
  const high = { ...video(h, 1080, '22222'), addedAt: 10 };
  h.state.items = [high, low];
  h.ctx.view = 'library';
  await h.render();
  assert.deepEqual(Array.from(h.ctx.visibleCards, card => card.resLabel), ['720p', '1080p']);
  h.ctx.settings.listOrder = 'oldest';
  await h.render();
  assert.deepEqual(Array.from(h.ctx.visibleCards, card => card.resLabel), ['1080p', '720p']);
  h.ctx.mediaSort = 'newest';
  await h.render();
  assert.deepEqual(Array.from(h.ctx.visibleCards, card => card.resLabel), ['720p', '1080p']);
  h.ctx.mediaSort = 'resolution';
  await h.render();
  assert.deepEqual(Array.from(h.ctx.visibleCards, card => card.resLabel), ['1080p', '720p']);
});

test('Library search combines with media filters and keeps video representations grouped', async () => {
  const h = harness();
  const low = video(h, 720);
  const high = video(h, 1080);
  h.state.items = [photo(h), low, high];
  h.ctx.view = 'library';
  h.ctx.mediaQuery = 'page';
  h.ctx.mediaFilter = 'video';
  await h.render();
  assert.equal(h.ctx.visibleCards.length, 1, 'two qualities represent one video');
  assert.equal(h.ctx.visibleCards[0].resLabel, '1080p');
  assert.deepEqual(h.counts(), { all: 2, video: 1, image: 1 });
  h.ctx.mediaFilter = 'image';
  await h.render();
  assert.equal(h.ctx.visibleCards.length, 1);
  assert.equal(h.ctx.visibleCards[0].kind, 'image');
  h.ctx.mediaFilter = 'video';
  h.ctx.mediaQuery = '720p';
  await h.render();
  assert.equal(h.ctx.visibleCards.length, 1, 'search finds a nondefault quality inside the video group');
  assert.equal(h.ctx.visibleCards[0].resLabel, '1080p');
});

test('A new nonmatching capture updates search totals despite unchanged result IDs', async () => {
  const h = harness();
  const clip = video(h);
  h.state.items = [clip, photo(h)];
  h.ctx.view = 'library';
  h.ctx.mediaQuery = 'track';
  await h.render();
  const visibleId = h.ctx.visibleCards[0].id;
  const before = h.formatCalls.filter(call => call.key === 'mediaResults').at(-1);
  assert.deepEqual({ ...before.values }, { shown: 1, total: 2 });
  h.state.items.push(h.ctx.makeItem('https://fixture.fbcdn.net/67890.jpg', 'image', 'page', 'dom', Date.now()));
  await h.render();
  assert.equal(h.ctx.visibleCards.length, 1);
  assert.equal(h.ctx.visibleCards[0].id, visibleId);
  const after = h.formatCalls.filter(call => call.key === 'mediaResults').at(-1);
  assert.deepEqual({ ...after.values }, { shown: 1, total: 3 });
  assert.deepEqual(h.counts(), { all: 1, video: 1, image: 0 });
});

test('Filter counts respect video grouping and the cover-photo visibility rule', async () => {
  const h = harness();
  const image = photo(h);
  const clip = { ...video(h), thumbUrl: image.url };
  h.state.items = [image, clip];
  h.ctx.view = 'library';
  await h.render();
  assert.deepEqual(h.counts(), { all: 1, video: 1, image: 1 });
  assert.equal(h.ctx.visibleCards.length, 1, 'All hides the video cover photo');
  h.ctx.mediaFilter = 'image';
  await h.render();
  assert.equal(h.ctx.visibleCards.length, 1, 'Images still exposes the cover photo');
  assert.equal(h.ctx.visibleCards[0].kind, 'image');
  assert.match(h.filters.image.getAttribute('aria-label'), /1$/);
});

test('Filter counts apply the query, videos-only preference and minimum video resolution', async () => {
  const h = harness();
  h.state.items = [photo(h), video(h, 720, '11111'), video(h, 1080, '22222')];
  h.ctx.view = 'library';
  h.ctx.settings.videosOnly = true;
  h.ctx.settings.minResolution = 1080;
  await h.render();
  assert.deepEqual(h.counts(), { all: 1, video: 1, image: 0 });
  h.ctx.mediaQuery = '720p';
  await h.render();
  assert.deepEqual(h.counts(), { all: 0, video: 0, image: 0 });
  h.ctx.mediaQuery = '1080p';
  await h.render();
  assert.deepEqual(h.counts(), { all: 1, video: 1, image: 0 });
});

test('Saved ordering follows receipt time and receipt quality when a higher live quality returns', async () => {
  const h = harness();
  const lowReceipt = { ...receiptFor(h, video(h, 720, '11111')), savedAt: 90 };
  const highReceipt = { ...receiptFor(h, video(h, 1080, '22222')), savedAt: 30 };
  h.state.saved = [highReceipt, lowReceipt];
  h.state.items = [video(h, 1080, '11111')];
  h.ctx.view = 'saved';
  await h.render();
  assert.deepEqual(Array.from(h.ctx.visibleCards, card => card.resLabel), ['720p', '1080p']);
  h.ctx.mediaSort = 'oldest';
  await h.render();
  assert.deepEqual(Array.from(h.ctx.visibleCards, card => card.resLabel), ['1080p', '720p']);
  h.ctx.mediaSort = 'resolution';
  await h.render();
  assert.equal(h.ctx.visibleCards[0].id, highReceipt.id, 'receipt quality outranks a higher revived live capture');
  assert.equal(h.ctx.visibleCards[1].availableResLabel, '1080p');
});
