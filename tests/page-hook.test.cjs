// The bundled hook and relay merge run in isolated VMs, with synthetic media.
// No browser, Facebook request, account access or download is involved.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const root = path.join(__dirname, '..');
function between(source, first, after) {
  const start = source.indexOf(first);
  const end = source.indexOf(after, start + first.length);
  assert.ok(start >= 0 && end > start, 'bundle module boundaries exist');
  return source.slice(start, end);
}
function harness() {
  const source = fs.readFileSync(path.join(root, 'page-hook.js'), 'utf8');
  const shared = between(source, '  // src/shared/media-id.ts', '  // src/shared/hook-attr.ts');
  const capture = between(source, '  var THUMB_KEYS =', '  var scanQueue =');
  const posted = [], sets = [];
  class TrackedSet extends Set { constructor(...args) { super(...args); sets.push(this); } }
  const c = vm.createContext({ URL, URLSearchParams, TextEncoder, TextDecoder, atob, btoa, Date, setTimeout, clearTimeout, Set: TrackedSet, post: items => posted.push(...items), location: { pathname: '/', search: '' } });
  vm.runInContext(shared + capture, c);
  const content = fs.readFileSync(path.join(root, 'content.js'), 'utf8');
  const relay = vm.createContext({ URL, URLSearchParams, TextEncoder, atob, btoa, Date });
  vm.runInContext(between(content, '  // src/shared/media-id.ts', '  // src/shared/acked-batch.ts'), relay);
  return { c, posted, sets, merge: incoming => relay.mergeMedia([], incoming)[0] };
}
const video = 'https://fixture.fbcdn.net/v/t42/12345.mp4';
const audio = 'https://fixture.fbcdn.net/v/t42/audio.m4a';
const thumb = 'https://fixture.fbcdn.net/v/t42/thumb.jpg';
const plain = { playable_url: video };
const detailed = {
  preferred_thumbnail: { uri: thumb },
  all_video_dash_prefetch_representations: [
    { base_url: video, mime_type: 'video/mp4', codecs: 'avc1.64002a', width: 1920, height: 1080 },
    { base_url: audio, mime_type: 'audio/mp4', codecs: 'mp4a.40.2' }
  ]
};
for (const [label, data] of [['plain before DASH', { plain, detailed }], ['DASH before plain', { detailed, plain }]]) {
  test(`page-hook: ${label} preserves audio and resolution through the real relay merge`, async () => {
    const h = harness();
    await h.c.processScan(JSON.stringify({ data }), 'video', 'fixture');
    const merged = h.merge(h.posted);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].url, video);
    assert.equal(merged[0].audioUrl, audio);
    assert.equal(merged[0].thumbUrl, thumb);
    assert.equal(merged[0].dash, true);
    assert.equal(merged[0].width, 1920);
    assert.equal(merged[0].height, 1080);
    assert.deepEqual(Array.from(merged[0].trackIds), ['12345.mp4', 'audio.m4a']);
  });
}
test('page-hook: exact duplicate captures do not consume the item or text budget twice', () => {
  const h = harness();
  const item = h.c.makeItem(video, 'video', 'video', 'graphql', Date.now());
  const weight = value => JSON.stringify(value).length;
  const collector = h.c.dedupeCollector(h.c.createBoundedCollector({ maxItems: 2, maxWeight: 10000, weightOf: weight }));
  assert.equal(collector.add(item), true);
  assert.equal(collector.add({ ...item }), false);
  assert.equal(collector.items.length, 1);
  assert.equal(collector.weight, weight(item));
  assert.equal(collector.full, false);
});
test('page-hook: enrichment remains bounded by the item budget and does not grow the signature set after rejection', () => {
  const h = harness();
  const item = h.c.makeItem(video, 'video', 'video', 'graphql', Date.now());
  const enriched = { ...item, audioUrl: audio, dash: true, width: 1920, height: 1080 };
  const weight = value => JSON.stringify(value).length;
  const collector = h.c.dedupeCollector(h.c.createBoundedCollector({ maxItems: 2, maxWeight: 10000, weightOf: weight }));
  const signatures = h.sets.at(-1);
  assert.equal(collector.add(item), true);
  assert.equal(collector.add(enriched), true);
  assert.equal(collector.weight, weight(item) + weight(enriched));
  assert.equal(collector.add({ ...enriched, thumbUrl: thumb }), false);
  assert.equal(collector.full, true);
  for (let index = 0; index < 1000; index++) assert.equal(collector.add({ ...item, id: `extra-${index}` }), false);
  assert.equal(collector.items.length, 2);
  assert.equal(signatures.size, 2);
});
test('page-hook: enrichment is charged to the byte budget and a rejected payload is never remembered', () => {
  const h = harness();
  const item = h.c.makeItem(video, 'video', 'video', 'graphql', Date.now());
  const enriched = { ...item, audioUrl: audio, dash: true };
  const weight = value => JSON.stringify(value).length;
  const collector = h.c.dedupeCollector(h.c.createBoundedCollector({ maxItems: 10, maxWeight: weight(item) + weight(enriched) - 1, weightOf: weight }));
  const signatures = h.sets.at(-1);
  assert.equal(collector.add(item), true);
  assert.equal(collector.add(enriched), false);
  assert.equal(collector.full, true);
  assert.equal(collector.items.length, 1);
  assert.equal(collector.weight, weight(item));
  assert.equal(signatures.size, 1);
});
test('page-hook: duplicate raw GraphQL and regex fallback produce one exact capture', async () => {
  const h = harness();
  await h.c.processScan(JSON.stringify({ first: plain, second: plain }), 'reel', 'fixture');
  assert.equal(h.posted.length, 1);
  assert.equal(h.posted[0].source, 'reel');
  assert.equal(h.posted[0].url, video);
});
