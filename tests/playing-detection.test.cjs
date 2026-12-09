// Run with: node --test tests/playing-detection.test.cjs
// The shipped selector and overlay visibility helpers run against controlled DOM
// geometry. Messages are acknowledged locally; no browser, account or downloads.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const bounds = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
class Element {
  constructor(rect = bounds(0, 0, 1000, 800)) {
    this.rect = rect; this.parentElement = null; this.children = []; this.attrs = {};
    this.isConnected = true; this.clientLeft = 0; this.clientTop = 0; this.localName = 'div';
    this.style = { display: 'block', visibility: 'visible', opacity: '1', overflowX: 'visible', overflowY: 'visible', backgroundImage: 'none', backgroundColor: 'rgba(0, 0, 0, 0)', backdropFilter: 'none', boxShadow: 'none' };
  }
  get clientWidth() { return this.rect.width; }
  get clientHeight() { return this.rect.height; }
  get offsetWidth() { return this.rect.width; }
  get offsetHeight() { return this.rect.height; }
  getBoundingClientRect() { return this.rect; }
  getAttribute(name) { return this.attrs[name] ?? null; }
  contains(node) { return node === this || this.children.some(child => child.contains(node)); }
  append(node) { node.parentElement = this; this.children.push(node); }
}
class Video extends Element {
  constructor(rect, id = '12345') {
    super(rect); this.localName = 'video'; this.src = this.currentSrc = `https://fixture.fbcdn.net/${id}.mp4`;
    this.poster = ''; this.paused = false; this.ended = false; this.videoHeight = 720;
  }
}
class Image extends Element {
  constructor(rect, id = '54321') {
    super(rect); this.localName = 'img'; this.src = this.currentSrc = `https://fixture.fbcdn.net/${id}.jpg`;
    this.naturalWidth = this.naturalHeight = 1000;
  }
}
function section(source, first, after) {
  const start = source.indexOf(`  // ${first}`);
  const end = source.indexOf(`  // ${after}`, start + 1);
  assert.ok(start >= 0 && end > start, `Bundle section ${first} exists`);
  return source.slice(start, end);
}
function lazyModule(spec) {
  let done = false;
  return () => { if (!done) { done = true; Object.values(spec)[0](); } };
}
function harness(file, pathname = '/') {
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const messages = [], relayed = [], disposals = [], elements = [], intervals = new Map();
  const body = new Element();
  let clock = 0, timerId = 0, customHits, styleReads = 0;
  const noop = () => {};
  const painted = element => {
    for (let node = element; node; node = node.parentElement) {
      if (node.style.display === 'none' || node.style.visibility === 'hidden' || node.style.opacity === '0') return false;
    }
    return true;
  };
  const hitStack = (x, y) => customHits ? customHits(x, y) : elements.filter(el => {
    const r = el.rect;
    return painted(el) && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }).reverse().concat(body);
  const document = { hidden: false, elementsFromPoint: hitStack, addEventListener: noop,
    querySelectorAll: tag => elements.filter(el => tag === 'video' ? el instanceof Video : tag === 'img' && el instanceof Image) };
  const window = { innerWidth: 1000, innerHeight: 800, getComputedStyle: el => { styleReads++; return el.style; }, addEventListener: noop,
    setInterval: fn => { intervals.set(++timerId, fn); return timerId; }, setTimeout: () => ++timerId };
  const location = { pathname, search: '' };
  const ctx = vm.createContext({ document, window, location, URL, URLSearchParams, TextEncoder, atob, btoa,
    HTMLElement: Element, HTMLImageElement: Image, HTMLVideoElement: Video,
    getComputedStyle: window.getComputedStyle, performance: { now: () => clock }, Date,
    clearInterval: id => intervals.delete(id), clearTimeout: noop,
    chrome: { runtime: { sendMessage: async msg => { messages.push(msg); return { ok: true }; }, onMessage: { addListener: noop, removeListener: noop } },
      storage: { onChanged: { addListener: noop, removeListener: noop } } },
    withTimeout: promise => promise, loadSettings: async () => ({ inPageButton: false }), diagBump: noop,
    __esm: lazyModule, init_async: noop, init_diag: noop, init_i18n: noop, init_settings: noop, init_content_dom_scan: noop
  });
  const mediaStart = source.indexOf('  // src/shared/media-id.ts');
  const mediaEnd = source.indexOf('  // src/', source.indexOf('  // src/shared/media.ts') + 1);
  vm.runInContext(source.slice(mediaStart, mediaEnd) +
    section(source, 'src/shared/acked-latest.ts', 'src/shared/appearance.ts') +
    section(source, 'src/content/download-overlay.ts', 'src/content/visible-media.ts') +
    section(source, 'src/content/visible-media.ts', 'src/content/content-runtime.ts'), ctx);
  if (file.includes('recovery')) ctx.init_content_playing();
  ctx.currentMediaSource = () => ctx.mediaSourceFromLocation(location.pathname, location.search);
  ctx.createDownloadOverlay = () => ({ refresh: async () => {}, showResult: noop, dispose: noop });
  const runtime = { documentToken: 'fixture-document', isDisposed: () => false, alive: () => true, onTeardown: fn => disposals.push(fn) };
  const detector = ctx.setupPlayingDetection(runtime, false, { relay: items => relayed.push(...items), note: noop, scheduleTheme: noop });
  return { messages, relayed, body, location, styleReads: () => styleReads,
    add(el, parent = body) { elements.push(el); parent.append(el); return el; },
    setHits(fn) { customHits = fn; },
    async detect() { detector.detect(); for (let i = 0; i < 5; i++) await Promise.resolve(); },
    async settleEmpty() { await this.detect(); clock += 1300; await this.detect(); },
    latest() { return messages.filter(message => message.type === 'NOW_PLAYING').at(-1); },
    dispose() { disposals.forEach(fn => fn()); }
  };
}

for (const file of ['content.js', 'content-recovery.js']) {
  for (const hidden of ['visibility', 'opacity']) {
    test(`${file}: a ${hidden}-hidden video cannot become now-playing`, async () => {
      const h = harness(file);
      const video = h.add(new Video(bounds(0, 0, 1000, 800)));
      video.style[hidden] = hidden === 'visibility' ? 'hidden' : '0';
      await h.settleEmpty();
      assert.equal(h.latest().hasVideo, false);
      assert.equal(h.latest().ids.length, 0);
      assert.equal(h.relayed.length, 0);
      h.dispose();
    });
  }
  test(`${file}: an opaque sibling modal blocks the video behind it`, async () => {
    const h = harness(file);
    h.add(new Video(bounds(0, 0, 1000, 800)));
    const modal = h.add(new Element(bounds(0, 0, 1000, 800)));
    modal.style.backgroundColor = 'rgb(0, 0, 0)';
    modal.attrs.role = 'dialog';
    await h.settleEmpty();
    assert.equal(h.latest().hasVideo, false);
    assert.equal(h.latest().ids.length, 0);
    assert.equal(h.relayed.length, 0);
    h.dispose();
  });
  test(`${file}: the central photo stays an image while a sidebar video plays`, async () => {
    const h = harness(file, '/photo/');
    const photo = h.add(new Image(bounds(200, 100, 600, 600)));
    h.add(new Video(bounds(0, 0, 180, 180)));
    await h.detect();
    assert.equal(h.latest().hasVideo, false);
    assert.equal(h.latest().covers[0], photo.src);
    assert.equal(h.relayed[0].kind, 'image');
    h.dispose();
  });
  test(`${file}: fallback still finds exposed video when the viewport center is empty`, async () => {
    const h = harness(file, '/groups/example/');
    const video = h.add(new Video(bounds(20, 20, 300, 220)));
    await h.detect();
    assert.equal(h.latest().hasVideo, true);
    assert.equal(h.relayed[0].url, video.src);
    h.dispose();
  });
  test(`${file}: an ancestor's painted background remains behind its video`, async () => {
    const h = harness(file, '/reel/12345/');
    const wrapper = h.add(new Element());
    wrapper.style.backgroundColor = 'rgb(0, 0, 0)';
    const video = h.add(new Video(bounds(0, 0, 1000, 800)), wrapper);
    h.setHits(() => [wrapper, video, h.body]);
    await h.detect();
    assert.equal(h.latest().hasVideo, true);
    assert.equal(h.latest().vid, '12345');
    h.dispose();
  });
  test(`${file}: a central player control does not hide an otherwise exposed video`, async () => {
    const h = harness(file, '/watch/');
    const video = h.add(new Video(bounds(100, 100, 800, 600)));
    const control = h.add(new Element(bounds(450, 350, 100, 100)));
    control.style.backgroundColor = 'rgb(0, 0, 0)';
    h.setHits((x, y) => x >= 450 && x <= 550 && y >= 350 && y <= 450 ? [control, video, h.body] : [video, h.body]);
    await h.detect();
    assert.equal(h.latest().hasVideo, true);
    assert.equal(h.relayed[0].url, video.src);
    h.dispose();
  });
  test(`${file}: a transparent sibling controls layer does not hide the playing video`, async () => {
    const h = harness(file, '/watch/');
    const video = h.add(new Video(bounds(100, 100, 800, 600)));
    h.add(new Element(bounds(100, 100, 800, 600)));
    await h.detect();
    assert.equal(h.latest()?.hasVideo, true);
    assert.equal(h.relayed[0]?.url, video.src);
    h.dispose();
  });
  test(`${file}: non-media ancestor wrappers do not repeatedly traverse the same ancestry`, async () => {
    const h = harness(file);
    let parent = h.body;
    for (let i = 0; i < 40; i++) parent = h.add(new Element(), parent);
    h.add(new Video(bounds(0, 0, 1000, 800)), parent);
    await h.detect();
    assert.equal(h.latest().hasVideo, true);
    assert.ok(h.styleReads() < 160, `Expected linear style reads, received ${h.styleReads()}`);
    h.dispose();
  });
  test(`${file}: an invisible sibling with a painted background does not hide video`, async () => {
    const h = harness(file);
    const video = h.add(new Video(bounds(100, 100, 800, 600)));
    const control = h.add(new Element(bounds(100, 100, 800, 600)));
    control.style.backgroundColor = 'rgb(0, 0, 0)';
    control.style.opacity = '0';
    h.setHits(() => [control, video, h.body]);
    await h.detect();
    assert.equal(h.latest().hasVideo, true);
    assert.equal(h.relayed[0].url, video.src);
    h.dispose();
  });
  test(`${file}: a foreground photo blocks the playing video behind it`, async () => {
    const h = harness(file, '/photo/');
    h.add(new Video(bounds(200, 100, 600, 600)));
    const photo = h.add(new Image(bounds(200, 100, 600, 600)));
    await h.detect();
    assert.equal(h.latest().hasVideo, false);
    assert.equal(h.latest().covers[0], photo.src);
    assert.equal(h.relayed[0].kind, 'image');
    h.dispose();
  });
  test(`${file}: a video clipped out by its ancestor is not now-playing`, async () => {
    const h = harness(file);
    const crop = h.add(new Element(bounds(0, 0, 1000, 20)));
    crop.style.overflowY = 'hidden';
    h.add(new Video(bounds(0, 0, 1000, 800)), crop);
    await h.settleEmpty();
    assert.equal(h.latest().hasVideo, false);
    assert.equal(h.relayed.length, 0);
    h.dispose();
  });
  test(`${file}: late media and a changed currentSrc replace the current selection`, async () => {
    const h = harness(file, '/profile.php');
    await h.settleEmpty();
    const photo = h.add(new Image(bounds(200, 100, 600, 600)));
    await h.detect();
    assert.equal(h.latest().covers[0], photo.src);
    photo.src = photo.currentSrc = 'https://fixture.fbcdn.net/98765.jpg';
    await h.detect();
    assert.equal(h.latest().covers[0], photo.src);
    assert.equal(h.relayed.length, 2);
    h.dispose();
  });
}
