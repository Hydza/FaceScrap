// Run with: node --test tests/overlay.test.cjs
// Execute the shipped overlay in both bundles. The DOM double controls layout,
// occlusion and response order without depending on Facebook or making downloads.
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
class Element {
  constructor(tag, bounds = rect(0, 0, 0, 0)) {
    this.tagName = tag.toUpperCase(); this.localName = tag.toLowerCase(); this.bounds = bounds;
    this.children = []; this.attrs = new Map(); this.events = new Map(); this.isConnected = true;
    this.style = { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } };
    this.computed = { display: 'block', visibility: 'visible', opacity: '1', overflowX: 'visible', overflowY: 'visible', backgroundImage: 'none' };
    this.src = ''; this.poster = ''; this.paused = true; this.ended = false;
    this.naturalWidth = bounds.width; this.naturalHeight = bounds.height;
  }
  get currentSrc() { return this.src; }
  get clientWidth() { return this.bounds.width; }
  get clientHeight() { return this.bounds.height; }
  get clientLeft() { return 0; }
  get clientTop() { return 0; }
  getBoundingClientRect() { return this.bounds; }
  append(...items) { for (const item of items) { item.parentElement = this; this.children.push(item); } }
  appendChild(item) { this.append(item); return item; }
  contains(item) { return item === this || this.children.some(c => c.contains(item)); }
  attachShadow() { this.shadow = new Element('shadow'); return this.shadow; }
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  getAttribute(k) { return this.attrs.get(k) ?? null; }
  hasAttribute(k) { return this.attrs.has(k); }
  removeAttribute(k) { this.attrs.delete(k); }
  toggleAttribute(k, on) { if (on) this.setAttribute(k, ''); else this.removeAttribute(k); }
  addEventListener(k, fn) { if (!this.events.has(k)) this.events.set(k, new Set()); this.events.get(k).add(fn); }
  removeEventListener(k, fn) { this.events.get(k)?.delete(fn); }
  emit(k, extra = {}) { for (const fn of this.events.get(k) ?? []) fn({ target: this, preventDefault() {}, stopPropagation() {}, composedPath: () => [this], ...extra }); }
  querySelectorAll(selector) {
    const all = this.children.flatMap(c => [c, ...c.querySelectorAll('*')]);
    return all.filter(e => selector === '*' || selector.split(',').some(s => {
      s = s.trim();
      if (s === '[role="button"]') return e.getAttribute('role') === 'button';
      if (s.startsWith('.')) return (e.className ?? '').split(' ').includes(s.slice(1));
      return e.localName === s;
    }));
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  closest(selector) { for (let e = this; e; e = e.parentElement) { if (selector === '[data-video-id]' && e.hasAttribute('data-video-id')) return e; } return null; }
  remove() { this.isConnected = false; if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(c => c !== this); }
  focus() {}
}

function harness(file) {
  const html = new Element('html', rect(0, 0, 1000, 800)); html.scrollHeight = 2000;
  const body = new Element('body', rect(0, 0, 1000, 2000)); html.append(body);
  const doc = new Element('document'); doc.documentElement = html; doc.body = body; doc.hidden = false;
  doc.querySelectorAll = selector => html.querySelectorAll(selector);
  doc.createElement = tag => new Element(tag); doc.createElementNS = (_, tag) => new Element(tag);
  doc.getElementById = id => html.querySelectorAll('*').find(el => el.id === id);
  let hit;
  doc.elementsFromPoint = (x, y) => hit ? hit(x, y) : html.querySelectorAll('*').filter(el => {
    const r = el.bounds; return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }).reverse();
  const frames = new Map(); let frameId = 0;
  const win = new Element('window');
  Object.assign(win, { innerWidth: 1000, innerHeight: 800, getComputedStyle: el => el.computed,
    requestAnimationFrame: fn => { frames.set(++frameId, fn); return frameId; }, cancelAnimationFrame: id => frames.delete(id),
    setTimeout, clearTimeout });
  const observers = [];
  class Observer { constructor(fn) { this.fn = fn; observers.push(this); } observe() {} disconnect() { this.disposed = true; } }
  win.MutationObserver = win.ResizeObserver = Observer;
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const start = source.indexOf('  // src/content/download-overlay.ts');
  const end = source.indexOf('  // src/content/visible-media.ts', start);
  const module = source.slice(start, end);
  const context = vm.createContext({ document: doc, window: win, console, setTimeout, clearTimeout, Date,
    MutationObserver: Observer, ResizeObserver: Observer, HTMLVideoElement: Element, HTMLImageElement: Element,
    isFbcdn: s => /^https:\/\/[^/]*fbcdn\.net\//.test(s), isStaticFbAsset: () => false,
    fbcdnBackgroundUrl: () => null, storyCardMark2: () => '', reelVideoId: el => el.getAttribute('data-video-id'),
    t: key => key, init_i18n() {}, init_media() {},
    __esm: spec => () => Object.values(spec)[0]() });
  vm.runInContext(module + (file.includes('recovery') ? '\ninit_download_overlay();' : ''), context);
  const replies = []; const requests = [];
  const overlay = context.createDownloadOverlay({ doc, win, isAlive: () => true,
    sendMessage: message => { requests.push(message); return new Promise(resolve => replies.push(resolve)); } });
  const media = (tag, bounds, id = 'one') => {
    const el = new Element(tag, bounds); el.src = `https://fixture.fbcdn.net/${id}.${tag === 'video' ? 'mp4' : 'jpg'}`;
    body.append(el); return el;
  };
  const frame = () => { const pending = [...frames.values()]; frames.clear(); pending.forEach(fn => fn()); };
  const flush = async () => { for (let n = 0; n < 6; n++) await Promise.resolve(); };
  const wrap = () => doc.getElementById('vp-actions-root')?.shadow?.querySelector('.wrap');
  const shown = () => wrap()?.getAttribute('data-show') === '1';
  const answer = (kind = 'image', index = 0) => replies[index]?.({ ok: true, anchor: requests[index].anchor, media: { kind, labels: kind === 'video' ? ['1080p', '720p'] : [] } });
  return { context, doc, win, body, media, overlay, replies, requests, frame, flush, wrap, shown, answer, observers,
    setHit: fn => { hit = fn; } };
}

for (const file of ['content.js', 'content-recovery.js']) {
  test(`${file}: centre photo wins over a barely visible video`, () => {
    const h = harness(file); h.media('video', rect(200, 790, 600, 400)); const image = h.media('img', rect(250, 180, 500, 450));
    assert.equal(h.context.pickAnchorElement(h.doc, h.win), image);
    h.overlay.dispose();
  });
  test(`${file}: button stays inside the visible clipped media, away from the post header`, async () => {
    const h = harness(file); const image = h.media('img', rect(250, 80, 500, 700));
    const crop = new Element('div', rect(250, 220, 500, 500)); crop.computed.overflowY = 'hidden';
    h.body.children = []; h.body.append(crop); crop.append(image);
    const pending = h.overlay.refresh(); h.answer(); await pending;
    assert.equal(h.shown(), true);
    assert.equal(Number.parseFloat(h.wrap().style.top), 232);
    assert.equal(Number.parseFloat(h.wrap().style.left), 738);
    h.overlay.dispose();
  });
  test(`${file}: a reply for an old post cannot put a button on the next post`, async () => {
    const h = harness(file); const old = h.media('img', rect(250, 150, 500, 450), 'old');
    const pending = h.overlay.refresh(); old.remove(); h.media('img', rect(250, 150, 500, 450), 'new');
    h.answer(); await pending;
    assert.equal(h.shown(), false); h.overlay.dispose();
  });
  test(`${file}: scrolling hides a confirmed button as soon as the post changes`, async () => {
    const h = harness(file); const old = h.media('img', rect(250, 150, 500, 450), 'old');
    const pending = h.overlay.refresh(); h.answer(); await pending; assert.equal(h.shown(), true);
    old.remove(); h.media('img', rect(250, 150, 500, 450), 'new'); h.win.emit('scroll'); h.frame();
    assert.equal(h.shown(), false); h.overlay.dispose();
  });
  test(`${file}: button reappears after an obstruction is removed without waiting for options`, async () => {
    const h = harness(file); const image = h.media('img', rect(250, 150, 500, 450));
    const pending = h.overlay.refresh(); h.answer(); await pending;
    const blocker = new Element('div', rect(250, 150, 500, 450)); h.setHit(() => [blocker]);
    h.win.emit('scroll'); h.frame(); assert.equal(h.shown(), false);
    h.setHit(() => [image, h.body]); h.win.emit('scroll'); h.frame();
    assert.equal(h.shown(), true); h.overlay.dispose();
  });
  test(`${file}: late options cannot resurrect a disposed overlay`, async () => {
    const h = harness(file); h.media('img', rect(250, 150, 500, 450));
    const pending = h.overlay.refresh(); h.overlay.dispose(); h.answer(); await pending;
    assert.equal(h.shown(), false);
    assert.equal(h.doc.getElementById('vp-actions-root'), undefined);
  });
  test(`${file}: recycled media elements invalidate their previous options`, async () => {
    const h = harness(file); const image = h.media('img', rect(250, 150, 500, 450));
    const pending = h.overlay.refresh(); h.answer(); await pending;
    image.src = 'https://fixture.fbcdn.net/recycled.jpg'; h.win.emit('scroll'); h.frame();
    assert.equal(h.shown(), false);
    h.overlay.dispose();
  });
  test(`${file}: a small control in the same post cannot be covered by the button`, async () => {
    const h = harness(file); const image = h.media('img', rect(250, 150, 500, 450));
    const pending = h.overlay.refresh(); h.answer(); await pending;
    const control = new Element('button', rect(730, 150, 30, 25)); h.body.append(control);
    h.setHit((x, y) => x >= 730 && y < 175 ? [control, h.body] : [image, h.body]);
    h.win.emit('scroll'); h.frame();
    assert.equal(h.shown(), false, 'partial corner obstruction must hide the whole target');
    h.overlay.dispose();
  });
  test(`${file}: options for a different media kind are not displayed`, async () => {
    const h = harness(file); h.media('img', rect(250, 150, 500, 450));
    const pending = h.overlay.refresh(); h.answer('video'); await pending;
    assert.equal(h.shown(), false); h.overlay.dispose();
  });
  test(`${file}: an old response cannot override the new confirmed media`, async () => {
    const h = harness(file); const image = h.media('img', rect(250, 150, 500, 450));
    const first = h.overlay.refresh(); image.src = 'https://fixture.fbcdn.net/new.jpg';
    const second = h.overlay.refresh(); h.answer('image', 1); await second;
    assert.equal(h.shown(), true);
    h.replies[0]({ ok: true }); await first;
    assert.equal(h.shown(), true); h.overlay.dispose();
  });
  test(`${file}: repeated refreshes share one pending query for the same media`, async () => {
    const h = harness(file); h.media('img', rect(250, 150, 500, 450));
    const first = h.overlay.refresh(); const second = h.overlay.refresh();
    assert.equal(h.requests.length, 1); h.answer(); await Promise.all([first, second]);
    assert.equal(h.shown(), true); h.overlay.dispose();
  });
  test(`${file}: disabling the button clears the offer even after scrolling`, async () => {
    const h = harness(file); h.media('img', rect(250, 150, 500, 450));
    const first = h.overlay.refresh(); h.answer(); await first;
    const second = h.overlay.refresh(); h.replies[1]({ ok: true }); await second;
    h.win.emit('scroll'); h.frame();
    assert.equal(h.shown(), false); h.overlay.dispose();
  });
  test(`${file}: resize observation moves the button when media changes size`, async () => {
    const h = harness(file); const image = h.media('img', rect(250, 150, 500, 450));
    const pending = h.overlay.refresh(); h.answer(); await pending;
    image.bounds = rect(300, 200, 400, 350);
    h.observers[0].fn(); h.frame();
    assert.equal(h.shown(), true);
    assert.equal(Number.parseFloat(h.wrap().style.left), 688);
    assert.equal(Number.parseFloat(h.wrap().style.top), 212);
    h.overlay.dispose();
    assert.ok(h.observers.every(o => o.disposed));
  });
  test(`${file}: media hidden by its parent does not get a button`, async () => {
    const h = harness(file); h.media('img', rect(250, 150, 500, 450));
    h.body.computed.visibility = 'hidden';
    await h.overlay.refresh(); assert.equal(h.requests.length, 0);
    assert.equal(h.shown(), false); h.overlay.dispose();
  });
  test(`${file}: a stale click cannot start a download of another post`, async () => {
    const h = harness(file); const image = h.media('img', rect(250, 150, 500, 450));
    const pending = h.overlay.refresh(); h.answer(); await pending;
    image.src = 'https://fixture.fbcdn.net/new.jpg';
    h.wrap().querySelector('.trigger').emit('click'); h.frame();
    assert.equal(h.requests.length, 1); assert.equal(h.shown(), false);
    h.overlay.dispose();
  });
  test(`${file}: download results do not change the button for the next post`, async () => {
    const h = harness(file); const image = h.media('img', rect(250, 150, 500, 450));
    const pending = h.overlay.refresh(); h.answer(); await pending;
    h.wrap().querySelector('.trigger').emit('click');
    assert.equal(h.requests[1].type, 'FACESCRAP_REQUEST_PLAYING_DOWNLOAD');
    image.src = 'https://fixture.fbcdn.net/new.jpg';
    const next = h.overlay.refresh(); h.answer('image', 2); await next;
    h.replies[1]({ ok: true }); await h.flush();
    assert.equal(h.wrap().querySelector('.trigger').getAttribute('aria-label'), 'overlayDownload');
    h.overlay.dispose();
  });
  test(`${file}: a stalled options query expires and can be retried`, async () => {
    const h = harness(file); h.media('img', rect(250, 150, 500, 450));
    const timers = new Map(); let nextId = 0;
    h.win.setTimeout = (fn, ms) => { timers.set(++nextId, { fn, ms }); return nextId; };
    h.win.clearTimeout = id => timers.delete(id);
    const first = h.overlay.refresh();
    const timeout = [...timers.values()].find(timer => timer.ms === 5000);
    assert.ok(timeout); timeout.fn(); await first;
    assert.equal(h.shown(), false);
    const retry = h.overlay.refresh(); h.answer('image', 1); await retry;
    assert.equal(h.shown(), true);
    h.replies[0]({ ok: false }); await h.flush();
    assert.equal(h.shown(), true, 'the expired reply cannot undo the retry');
    h.overlay.dispose(); assert.equal(timers.size, 0);
  });
}
