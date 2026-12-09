// Run the shipped library query and ordering helpers against media metadata.
// No browser, network, signed-link persistence or downloads are involved.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

function harness() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'sidepanel', 'sidepanel.js'), 'utf8');
  const start = source.indexOf('  function normalizeMediaQuery(text)');
  const end = source.indexOf('  function offscreenBusyHere()', start);
  assert.ok(start >= 0 && end > start, 'shipped media query helper boundaries exist');
  const labels = {
    videoPage: 'Vídeo de página', imagePage: 'Fotografía de página',
    videoReel: 'Reel de vídeo', kindVideo: 'Vídeo', kindImage: 'Imagen',
    kindAudio: 'Audio', cardPhoto: 'Fotografía',
  };
  const ctx = vm.createContext({
    URL,
    t: key => labels[key] ?? key,
    presentationKey: (kind, source) => `${kind}${source[0].toUpperCase()}${source.slice(1)}`,
  });
  vm.runInContext(source.slice(start, end), ctx);
  return ctx;
}

test('Media query normalizes accents, case and edge whitespace', () => {
  const h = harness();
  assert.equal(h.normalizeMediaQuery('  RESOLUCIÓN  '), 'resolucion');
  assert.equal(h.normalizeMediaQuery(''), '');
  assert.equal(h.normalizeMediaQuery('   '), '');
});

test('Media query combines localized title, kind, source and resolution with AND terms', () => {
  const h = harness();
  const card = { id: 'video-1', kind: 'video', source: 'page', resLabel: '1080p' };
  assert.equal(h.matchesMediaQuery(card, 'VIDEO PAGINA 1080p'), true);
  assert.equal(h.matchesMediaQuery(card, '1080p video'), true);
  assert.equal(h.matchesMediaQuery(card, 'video 720p'), false);
  assert.equal(h.matchesMediaQuery(card, 'video reel'), false);
  assert.equal(h.matchesMediaQuery(card, '   '), true);
});

test('Media query searches URL path and dimensions without exposing signed query or fragment', () => {
  const h = harness();
  const card = {
    id: 'image-1?token=PRIVATE_ID_TOKEN#PRIVATE_ID_FRAGMENT', kind: 'image', source: 'page',
    target: { width: 1600, height: 1200, url: 'https://fixture.fbcdn.net/photos/family-trip.jpg?token=PRIVATE_TOKEN#PRIVATE_FRAGMENT' },
    thumbUrl: 'https://fixture.fbcdn.net/thumbs/preview-trip.jpg?sig=PRIVATE_THUMB_TOKEN',
  };
  assert.equal(h.matchesMediaQuery(card, 'family-trip'), true);
  assert.equal(h.matchesMediaQuery(card, '1600'), true);
  assert.equal(h.matchesMediaQuery(card, '1200'), true);
  assert.equal(h.matchesMediaQuery(card, 'preview-trip'), true);
  const indexed = h.mediaSearchText(card);
  for (const secret of ['private_token', 'private_fragment', 'private_thumb_token', 'private_id_token', 'private_id_fragment']) {
    assert.equal(indexed.includes(secret), false, `signed-link value ${secret} is not indexed`);
    assert.equal(h.matchesMediaQuery(card, secret), false);
  }
});

test('Media query handles a receipt without live capture and malformed thumbnail safely', () => {
  const h = harness();
  const receipt = { id: 'receipt-1', kind: 'video', source: 'reel', resLabel: '720p', stale: true, thumbUrl: 'not a valid URL' };
  assert.equal(h.matchesMediaQuery(receipt, 'reel 720p'), true);
  assert.equal(h.matchesMediaQuery(receipt, '1080p'), false);
  assert.doesNotThrow(() => h.mediaSearchText(receipt));
});

test('Media resolution order preserves receipt resolution instead of using a revived live quality', () => {
  const h = harness();
  assert.equal(h.mediaResolutionRank({ resLabel: '720p', target: { width: 1920, height: 1080 } }), 720);
  assert.equal(h.mediaResolutionRank({ target: { width: 1080, height: 1920 } }), 1080);
  assert.equal(h.mediaResolutionRank({ target: { width: 1920, height: 1080 } }), 1080);
  assert.equal(h.mediaResolutionRank({}), 0);
});

test('Media ordering returns a copy and orders newest/oldest independently of input order', () => {
  const h = harness();
  const cards = [
    { id: 'middle', at: 20 }, { id: 'old', at: 10 }, { id: 'new', at: 30 },
  ];
  assert.deepEqual(Array.from(h.sortMediaCards(cards, 'newest'), card => card.id), ['new', 'middle', 'old']);
  assert.deepEqual(Array.from(h.sortMediaCards(cards, 'oldest'), card => card.id), ['old', 'middle', 'new']);
  assert.notEqual(h.sortMediaCards(cards, 'newest'), cards);
  assert.deepEqual(cards.map(card => card.id), ['middle', 'old', 'new']);
});

test('Media resolution ordering uses descending quality then recent time and stable ties', () => {
  const h = harness();
  const cards = [
    { id: 'unknown', at: 100 },
    { id: '720-recent', at: 50, resLabel: '720p' },
    { id: '1080-old', at: 10, resLabel: '1080p' },
    { id: '1080-new-a', at: 30, resLabel: '1080p' },
    { id: '1080-new-b', at: 30, target: { width: 1920, height: 1080 } },
  ];
  assert.deepEqual(Array.from(h.sortMediaCards(cards, 'resolution'), card => card.id), [
    '1080-new-a', '1080-new-b', '1080-old', '720-recent', 'unknown',
  ]);
  assert.deepEqual(cards.map(card => card.id), ['unknown', '720-recent', '1080-old', '1080-new-a', '1080-new-b']);
});
