// Shipped capture modules with synthetic DOM events and GraphQL payloads.
// No Facebook requests, account access or downloads.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const videoA = 'https://fixture.fbcdn.net/12345.mp4';
const videoB = 'https://fixture.fbcdn.net/67890.mp4';
const photo = 'https://fixture.fbcdn.net/photo.jpg';
const audio = 'https://fixture.fbcdn.net/audio.m4a';
function section(source, first, after) {
  const start = source.indexOf(first), end = source.indexOf(after, start + first.length);
  assert.ok(start >= 0 && end > start, first);
  return source.slice(start, end);
}
function domHarness(file, imageCount = 0) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const listeners = new Map(), timers = new Map(), disposals = [], relayed = [];
  let timerId = 0, observer, documentQueries = 0, itemReads = 0;
  class Element {
    constructor(localName, children = []) {
      Object.assign(this, { localName, nodeType: 1, children, isConnected: true });
      for (const child of children) child.parentElement = this;
    }
    get firstElementChild() { return this.children[0]; }
    querySelectorAll(selector) {
      const tags = selector.split(/,\s*/);
      return this.children.flatMap(child => [
        ...(tags.includes(child.localName) ? [child] : []), ...child.querySelectorAll(selector)
      ]);
    }
  }
  class Video extends Element {
    constructor() { super('video'); this.src = this.currentSrc = videoA; this.poster = ''; }
  }
  class Image extends Element {
    constructor(src) { super('img'); Object.assign(this, { src, naturalWidth: 1000, naturalHeight: 1000 }); }
  }
  const video = new Video();
  const images = Array.from({ length: imageCount }, (_, i) => new Image(`https://fixture.fbcdn.net/${i}.jpg`));
  const body = new Element('body', [video, ...images]);
  const document = { documentElement: body, readyState: 'complete',
    querySelectorAll(selector) { documentQueries++; return body.querySelectorAll(selector); },
    addEventListener: (event, callback) => listeners.set(event, callback) };
  const ctx = vm.createContext({ document, location: { pathname: '/', search: '' }, Date,
    window: { addEventListener() {}, setTimeout: fn => { timers.set(++timerId, fn); return timerId; } },
    clearTimeout: id => timers.delete(id), HTMLVideoElement: Video, HTMLImageElement: Image,
    MutationObserver: class {
      constructor(callback) { this.callback = callback; observer = this; }
      observe(_target, options) { this.options = options; }
      disconnect() { this.disconnected = true; }
    },
    MEDIA_QUEUE_MAX_ITEMS: 2000, MIN_MEDIA_DIMENSION_PX: 200,
    isFbcdn: url => url.startsWith('https://fixture.fbcdn.net/'), isStaticFbAsset: () => false,
    makeItem(url, kind, source) { itemReads++; return { id: url, url, kind, source }; },
    mediaSourceFromLocation: () => 'video',
    diagBump() {}, diagDrain: () => ({}),
    __esm: spec => () => Object.values(spec)[0](), init_media() {}, init_content_media_relay() {}, init_diag() {} });
  vm.runInContext(section(source, '  // src/content/content-dom-scan.ts', '  // src/content/content-ingress-limits.ts'), ctx);
  if (file.includes('recovery')) ctx.init_content_dom_scan();
  ctx.setupDomScan({ signal: {}, onTeardown: fn => disposals.push(fn) }, {
    scheduleTheme() {}, relay: items => relayed.push(...items), note() {}, reportDiag() {}, onImageLoaded() {} });
  return { video, relayed, timers, observer, Image, Element,
    reads: () => ({ documentQueries, itemReads }),
    append(node, parent = body) {
      node.parentElement = parent;
      parent.children.push(node);
      observer.callback([{ type: 'childList', target: parent, addedNodes: [node] }]);
    },
    mutate(attributeName, target = video) {
      // A native observer only delivers records covered by its observation.
      if (observer.options.attributes && (!observer.options.attributeFilter || observer.options.attributeFilter.includes(attributeName))) {
        observer.callback([{ type: 'attributes', attributeName, target }]);
      }
    },
    emit(event, target = video) { listeners.get(event)?.({ target }); },
    flush() { for (const [id, fn] of [...timers]) { timers.delete(id); fn(); } },
    dispose() { disposals.forEach(fn => fn()); } };
}
for (const file of ['content.js', 'content-recovery.js']) {
  test(`${file}: a long feed only reads new media after the initial scan`, () => {
    const h = domHarness(file, 2100);
    assert.equal(h.relayed.length, 2101);
    const initial = h.reads();
    h.append(new h.Element('span'));
    h.flush();
    assert.deepEqual(h.reads(), initial, 'unrelated inserts must not rescan the feed');
    assert.equal(h.relayed.length, 2101, 'evicted signatures must not cause old media to be re-sent');

    const image = new h.Image(photo);
    h.append(new h.Element('article', [image]));
    h.flush();
    assert.deepEqual(h.reads(), { ...initial, itemReads: initial.itemReads + 1 });
    assert.equal(h.relayed.length, 2102);
    assert.equal(h.relayed.at(-1).url, photo);
    h.dispose();
  });
  test(`${file}: reusing an off-center video with a new src captures the replacement`, () => {
    const h = domHarness(file);
    assert.deepEqual(h.relayed.map(item => item.url), [videoA]);
    h.video.currentSrc = h.video.src = videoB;
    h.mutate('src'); h.flush();
    assert.deepEqual(h.relayed.map(item => item.url), [videoA, videoB]);
    h.mutate('src'); h.flush();
    assert.equal(h.relayed.length, 2, 'unchanged resources stay deduplicated');
    h.dispose();
  });
  test(`${file}: a loaded video source is captured after currentSrc catches up`, () => {
    const h = domHarness(file);
    h.video.src = videoB;
    h.mutate('src'); h.flush();
    assert.equal(h.relayed.length, 1, 'the old currentSrc is still selected during loading');
    h.video.currentSrc = videoB;
    h.emit('loadedmetadata'); h.flush();
    assert.deepEqual(h.relayed.map(item => item.url), [videoA, videoB]);
    h.dispose();
  });
  test(`${file}: changing a nested source captures only the affected picture and video`, () => {
    const h = domHarness(file);
    const source = new h.Element('source');
    const image = new h.Image(photo);
    h.append(new h.Element('picture', [source, image]));
    h.flush();
    const before = h.reads();
    image.currentSrc = 'https://fixture.fbcdn.net/replacement.jpg';
    h.mutate('srcset', source);
    h.flush();
    assert.equal(h.relayed.at(-1).url, image.currentSrc);

    const videoSource = new h.Element('source');
    h.video.currentSrc = videoB;
    h.append(videoSource, h.video);
    h.flush();
    assert.equal(h.relayed.at(-1).url, videoB);
    assert.deepEqual(h.reads(), { ...before, itemReads: before.itemReads + 2 });
    h.dispose();
  });
  test(`${file}: replacing a poster captures the new association and teardown cancels scans`, () => {
    const h = domHarness(file);
    h.video.poster = photo;
    h.mutate('poster'); h.mutate('poster');
    assert.equal(h.timers.size, 1, 'multiple mutations share one throttled scan');
    h.flush();
    assert.ok(h.relayed.some(item => item.url === videoA && item.thumbUrl === photo));
    assert.ok(h.relayed.some(item => item.url === photo && item.kind === 'image'));
    h.mutate('style');
    assert.equal(h.timers.size, 0, 'unrelated style churn does not scan the document');
    h.mutate('src'); h.dispose();
    assert.equal(h.timers.size, 0);
    assert.equal(h.observer.disconnected, true);
  });
}
test('toolbar badge shows exact small totals and marks overflow', async () => {
  const source = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
  const written = [];
  const ctx = vm.createContext({ chrome: { action: {
    setBadgeBackgroundColor: async () => {},
    setBadgeText: async ({ text }) => written.push(text)
  } }, console });
  vm.runInContext(section(source, '  var badgeColorReady', '  chrome.tabs.onRemoved.addListener('), ctx);
  for (const count of [0, 1, 99, 100, 999, 1000, 1500, 0]) await ctx.setBadge(7, count);
  assert.deepEqual(written, ['', '1', '99', '99+', '99+', '99+', '99+', '']);
});
function hookHarness() {
  const source = fs.readFileSync(path.join(root, 'page-hook.js'), 'utf8');
  const posted = [];
  const ctx = vm.createContext({ URL, URLSearchParams, TextEncoder, TextDecoder, atob, btoa, Date,
    setTimeout, clearTimeout, location: { pathname: '/', search: '' }, post: items => posted.push(...items) });
  vm.runInContext(section(source, '  // src/shared/media-id.ts', '  // src/shared/hook-attr.ts') +
    section(source, '  var THUMB_KEYS =', '  var scanQueue ='), ctx);
  return { posted, ctx };
}
const data = { playable_url: videoA, preferred_thumbnail: { uri: photo, width: 1200, height: 800 },
  all_video_dash_prefetch_representations: [
    { base_url: videoA, mime_type: 'video/mp4', codecs: 'avc1.64002a', width: 1920, height: 1080 },
    { base_url: audio, mime_type: 'audio/mp4', codecs: 'mp4a.40.2' }
  ] };
for (const prefix of ['', 'for (;;);', '  for (;;);  ']) {
  test(`page-hook: ${JSON.stringify(prefix)} JSON preserves audio, image dimensions and thumbnails`, async () => {
    const h = hookHarness();
    await h.ctx.processScan(prefix + JSON.stringify({ data }), 'reel', 'fixture');
    const detailed = h.posted.find(item => item.kind === 'video' && item.audioUrl === audio);
    assert.ok(detailed, 'the structured DASH representations are harvested');
    assert.equal(detailed.height, 1080);
    assert.equal(detailed.thumbUrl, photo);
    const image = h.posted.find(item => item.kind === 'image' && item.url === photo);
    assert.ok(image, 'structured image evidence is retained');
    assert.equal(image.width, 1200); assert.equal(image.height, 800);
    assert.equal(detailed.source, 'reel');
  });
}
test('page-hook: a prefixed first record does not drop later JSON records or evaluate text', async () => {
  const h = hookHarness();
  const second = { image: { uri: 'https://fixture.fbcdn.net/second.jpg', width: 640, height: 480 } };
  await h.ctx.processScan('for (;;);' + JSON.stringify({ data }) + '\n' + JSON.stringify(second) +
    '\nglobalThis.executed = true;', 'story', 'fixture');
  assert.ok(h.posted.some(item => item.url === videoA && item.audioUrl === audio));
  assert.ok(h.posted.some(item => item.url === second.image.uri));
  assert.equal(h.ctx.executed, undefined);
});
