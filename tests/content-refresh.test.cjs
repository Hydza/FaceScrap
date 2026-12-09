// Execute the shipped modules without contacting Facebook or making downloads.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const root = path.join(__dirname, '..');
function moduleRange(source, first, after) {
  const start = source.indexOf(`  // ${first}`);
  const end = source.indexOf(`  // ${after}`, start + 1);
  assert.ok(start >= 0 && end > start, 'compiled module boundaries exist');
  return source.slice(start, end);
}
function lazyModule(spec) {
  let initialized = false;
  return () => { if (!initialized) { initialized = true; Object.values(spec)[0](); } };
}
function mediaHarness(file) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const start = source.indexOf('  // src/shared/media-id.ts');
  const end = source.indexOf('  // src/', source.indexOf('  // src/shared/media.ts') + 1);
  const ctx = vm.createContext({ URL, URLSearchParams, TextEncoder, atob, btoa, Date, __esm: lazyModule });
  vm.runInContext(source.slice(start, end), ctx);
  if (file.includes('recovery')) ctx.init_media();
  return ctx;
}
const now = Date.now();
const signed = (name, expiry, extra = '') => `https://video.fixture.fbcdn.net/v/t42/${name}?oe=${expiry}&oh=SIGNATURE_${expiry}${extra}`;
for (const file of ['content.js', 'content-recovery.js', 'service-worker.js', 'sidepanel/sidepanel.js']) {
  const c = mediaHarness(file);
  const item = (expiry, kind = 'video') => c.makeItem(signed(kind === 'image' ? 'photo.jpg' : '12345.mp4', expiry), kind, 'video', 'graphql', now);
  test(`${file}: a renewed signature replaces the expired URL without losing metadata`, () => {
    const previous = { ...item('111'), addedAt: now - 1000, audioUrl: signed('audio.m4a', '111'), thumbUrl: signed('thumb.jpg', '111'), dash: true, width: 1920, height: 1080, durationSec: 45, trackIds: ['video-track', 'audio-track'] };
    const incoming = item('999');
    const [[merged], changed] = c.mergeMedia([previous], [incoming], now);
    assert.equal(merged.url, incoming.url);
    assert.equal(changed, true);
    for (const key of ['addedAt', 'audioUrl', 'thumbUrl', 'dash', 'width', 'height', 'durationSec']) assert.equal(merged[key], previous[key], key);
    assert.deepEqual(Array.from(merged.trackIds), previous.trackIds);
    assert.equal(c.mergeMedia([merged], [incoming], now)[1], false, 'the same capture does not churn');
    assert.equal(c.mergeMedia([merged], [previous], now)[0][0].url, incoming.url, 'an older token cannot return');
  });
  test(`${file}: existing audio and thumbnail links can renew independently`, () => {
    const previous = { ...item('111'), audioUrl: signed('audio.m4a', '111'), thumbUrl: signed('thumb.jpg', '111'), dash: true };
    const incoming = { ...item('111'), audioUrl: signed('audio.m4a', '999'), thumbUrl: signed('thumb.jpg', '999') };
    const [[merged], changed] = c.mergeMedia([previous], [incoming], now);
    assert.equal(changed, true);
    assert.equal(merged.audioUrl, incoming.audioUrl);
    assert.equal(merged.thumbUrl, incoming.thumbUrl);
    assert.equal(merged.dash, true);
  });
  test(`${file}: unrelated tracks and thumbnails cannot replace established associations`, () => {
    const previous = { ...item('111'), audioUrl: signed('audio.m4a', '111'), thumbUrl: signed('thumb.jpg', '111'), dash: true };
    const incoming = { ...item('111'), audioUrl: signed('other-audio.m4a', '999'), thumbUrl: signed('other-thumb.jpg', '999') };
    const [[merged], changed] = c.mergeMedia([previous], [incoming], now);
    assert.equal(changed, false);
    assert.equal(merged.audioUrl, previous.audioUrl);
    assert.equal(merged.thumbUrl, previous.thumbUrl);
  });
  test(`${file}: GraphQL audio supersedes a network association regardless of arrival order`, () => {
    const network = { ...item('111'), origin: 'network', dash: true, audioUrl: signed('network-audio.m4a', '111') };
    const graphql = { ...item('111'), origin: 'graphql', dash: true, audioUrl: signed('best-audio.m4a', '111') };
    for (const [first, second] of [[network, graphql], [graphql, network]]) {
      const [stored] = c.mergeMedia([], [first], now);
      const [[result]] = c.mergeMedia(stored, [second], now);
      assert.equal(result.audioUrl, graphql.audioUrl);
      assert.equal(result.audioOrigin, 'graphql');
    }
  });
  test(`${file}: a previously stored WebM audio association is stripped`, () => {
    const poisoned = { ...item('111'), origin: 'network', dash: true, audioUrl: signed('audio.webm', '111') };
    const [[result], changed] = c.mergeMedia([poisoned], [], now);
    assert.equal(changed, true);
    assert.equal(result.audioUrl, undefined);
  });
  test(`${file}: a capture classified as audio does not gain a video remux association`, () => {
    const audio = { ...item('111', 'audio'), origin: 'network' };
    const video = { ...item('111'), dash: true, audioUrl: signed('audio.m4a', '111') };
    const [[result]] = c.mergeMedia([audio], [video], now);
    assert.equal(result.kind, 'audio');
    assert.equal(result.audioUrl, undefined);
  });
  test(`${file}: a refreshed image keeps full resolution when dimensions are absent`, () => {
    const previous = { ...item('111', 'image'), width: 1600, height: 1200 };
    const incoming = item('999', 'image');
    const [[merged]] = c.mergeMedia([previous], [incoming], now);
    assert.equal(merged.url, incoming.url);
    assert.equal(merged.width, previous.width);
    assert.equal(merged.height, previous.height);
  });
  test(`${file}: expired same-size images and lower resolution captures do not downgrade saved images`, () => {
    const previous = { ...item('999', 'image'), width: 1600, height: 1200 };
    for (const incoming of [{ ...item('111', 'image'), width: 1600, height: 1200 }, { ...item('aaa', 'image'), width: 400, height: 300 }]) {
      const [[merged], changed] = c.mergeMedia([previous], [incoming], now);
      assert.equal(changed, false);
      assert.equal(merged.url, previous.url);
      assert.equal(merged.width, 1600);
    }
  });
  test(`${file}: URL refresh does not switch crop, representation or byte range`, () => {
    const previous = item('111');
    for (const extra of ['&stp=dst-mp4_s320x320', '&tag=low', '&bytestart=100&byteend=200', '&quality=low']) {
      const incoming = { ...item('999'), url: signed('12345.mp4', '999', extra) };
      const [merged] = c.mergeMedia([previous], [incoming], now);
      assert.equal(merged.find(entry => entry.id === previous.id).url, previous.url);
    }
  });
  test(`${file}: higher resolution images can still be promoted`, () => {
    const previous = { ...item('111', 'image'), width: 400, height: 300 };
    const incoming = { ...item('999', 'image'), width: 1600, height: 1200 };
    const [[merged], changed] = c.mergeMedia([previous], [incoming], now);
    assert.equal(changed, true);
    assert.equal(merged.url, incoming.url);
    assert.equal(merged.width, 1600);
    assert.equal(merged.height, 1200);
  });
  test(`${file}: indistinguishable expiry and absent expiry preserve the current URL`, () => {
    for (const expiry of ['999', '']) {
      const previous = item(expiry);
      const incoming = { ...previous, url: previous.url.replace('SIGNATURE_', 'OTHER_') };
      const [[merged], changed] = c.mergeMedia([previous], [incoming], now);
      assert.equal(changed, false);
      assert.equal(merged.url, previous.url);
    }
  });
}

function domHarness(file, readyState) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const listeners = new Map(), timers = new Map(), batches = [], disposals = [];
  let timerId = 0;
  class Image {}
  const image = Object.assign(new Image(), { localName: 'img', isConnected: true, src: 'https://fixture.fbcdn.net/photo.jpg', naturalWidth: 1000, naturalHeight: 1000 });
  const document = { readyState, documentElement: {}, addEventListener: (name, fn) => listeners.set(name, fn), querySelectorAll: () => [image] };
  const ctx = vm.createContext({ document, window: { setTimeout: fn => { timers.set(++timerId, fn); return timerId; } }, clearTimeout: id => timers.delete(id), MutationObserver: class { observe() {} disconnect() {} }, HTMLImageElement: Image, MEDIA_QUEUE_MAX_ITEMS: 2000, MIN_MEDIA_DIMENSION_PX: 200, isFbcdn: () => true, isStaticFbAsset: () => false, makeItem: (url, kind, source) => ({ id: url, url, kind, source }), mediaSourceFromLocation: () => 'video', location: { pathname: '/', search: '' }, diagBump() {}, diagDrain: () => ({}), __esm: lazyModule, init_media() {}, init_content_media_relay() {}, init_diag() {} });
  vm.runInContext(moduleRange(source, 'src/content/content-dom-scan.ts', 'src/content/content-ingress-limits.ts'), ctx);
  if (file.includes('recovery')) ctx.init_content_dom_scan();
  ctx.setupDomScan({ signal: {}, onTeardown: fn => disposals.push(fn) }, { scheduleTheme() {}, relay: items => batches.push(...items), note() {}, reportDiag() {}, onImageLoaded() {} });
  return { batches, image, listeners, timers, dispose: () => disposals.forEach(fn => fn()) };
}
for (const file of ['content.js', 'content-recovery.js']) {
  for (const readyState of ['interactive', 'complete']) {
    test(`${file}: ${readyState} documents capture existing media during installation`, () => {
      const h = domHarness(file, readyState);
      assert.equal(h.batches.length, 1);
      assert.equal(h.batches[0].width, 1000);
      h.dispose();
      assert.equal(h.timers.size, 0);
    });
  }
  test(`${file}: document_start waits for DOMContentLoaded and avoids duplicate captures`, () => {
    const h = domHarness(file, 'loading');
    assert.equal(h.batches.length, 0);
    h.listeners.get('DOMContentLoaded')();
    assert.equal(h.batches.length, 1);
    h.listeners.get('load')({ target: h.image });
    for (const callback of h.timers.values()) callback();
    assert.equal(h.batches.length, 1);
    h.dispose();
  });
}
