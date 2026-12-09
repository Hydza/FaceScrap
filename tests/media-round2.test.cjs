// MPD capture regression against the shipped hook; native DOM boundary simulated.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const source = fs.readFileSync(path.join(__dirname, '..', 'page-hook.js'), 'utf8');
class Element {
  constructor(tag, attrs = {}, children = [], textContent = '') {
    Object.assign(this, { tag, attrs, children, textContent });
    for (const child of children) child.parentNode = this;
  }
  getAttribute(key) { return this.attrs[key] ?? null; }
  getElementsByTagName(tag) { return this.children.flatMap(child => [...(child.tag === tag ? [child] : []), ...child.getElementsByTagName(tag)]); }
}
function representation(id, kind, bitrate) {
  const url = `https://fixture.fbcdn.net/${id}.${kind === 'video' ? 'mp4' : 'm4a'}`;
  return new Element('AdaptationSet', { mimeType: `${kind}/mp4`, codecs: kind === 'video' ? 'avc1.64000D' : 'mp4a.40.2' }, [new Element('Representation', { id, bandwidth: String(bitrate) }, [new Element('BaseURL', {}, [], url)])]);
}
function period(id, attrs = {}) {
  return new Element('Period', { id, ...attrs }, [representation(`${id}-video`, 'video', 500000), representation(`${id}-audio`, 'audio', id === 'p1' ? 96000 : 128000)]);
}
function harness(periods, attrs = {}) {
  const doc = new Element('#document', {}, [new Element('MPD', attrs, periods)]);
  const posted = [];
  const c = vm.createContext({ URL, URLSearchParams, TextEncoder, TextDecoder, atob, btoa, Date, setTimeout, clearTimeout, DOMParser: class { parseFromString() { return doc; } }, post: items => posted.push(...items), location: { pathname: '/', search: '' } });
  const start = source.indexOf('// src/shared/media-id.ts');
  const end = source.indexOf('// src/shared/hook-attr.ts', start);
  const captureStart = source.indexOf('  var THUMB_KEYS =');
  const captureEnd = source.indexOf('  var scanQueue =', captureStart);
  assert.ok(start >= 0 && end > start && captureStart >= 0 && captureEnd > captureStart);
  vm.runInContext(source.slice(start, end) + source.slice(captureStart, captureEnd), c);
  return { c, posted };
}
test('captured multi-Period MPD pairs audio, duration and representation groups within each Period', async () => {
  const h = harness([period('p1', { start: 'PT0S', duration: 'PT2S' }), period('p2', { start: 'PT2S', duration: 'PT2S' })], { mediaPresentationDuration: 'PT4S' });
  await h.c.processScan(JSON.stringify({ dash_manifest: '<MPD mediaPresentationDuration="PT4S"><Period></Period><Period></Period></MPD>' }), 'video', 'fixture');
  assert.equal(h.posted.length, 2);
  for (const item of h.posted) {
    const id = item.url.includes('p1-video') ? 'p1' : 'p2';
    assert.equal(item.audioUrl, `https://fixture.fbcdn.net/${id}-audio.m4a`);
    assert.equal(item.durationSec, 2);
    assert.deepEqual(Array.from(item.trackIds), [`${id}-video.mp4`, `${id}-audio.m4a`]);
  }
});
test('a single Period without an explicit duration retains the MPD duration', () => {
  const h = harness([period('p1')], { mediaPresentationDuration: 'PT2S' });
  const pairs = h.c.fromMpdXml('<MPD/>');
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].audioUrl, 'https://fixture.fbcdn.net/p1-audio.m4a');
  assert.equal(pairs[0].durationSec, 2);
});
test('a single Period starting later uses the remaining presentation duration', () => {
  const h = harness([period('p1', { start: 'PT1S' })], { mediaPresentationDuration: 'PT4S' });
  assert.equal(h.c.fromMpdXml('<MPD/>')[0].durationSec, 3);
});
test('multi-Period durations can be inferred from adjacent starts and the MPD end', () => {
  const h = harness([period('p1', { start: 'PT0S' }), period('p2', { start: 'PT2S' })], { mediaPresentationDuration: 'PT4S' });
  const pairs = h.c.fromMpdXml('<MPD/>');
  assert.deepEqual(Array.from(pairs, p => p.durationSec), [2, 2]);
});
test('declared Period durations infer subsequent starts when start attributes are absent', () => {
  const h = harness([period('p1', { duration: 'PT2S' }), period('p2', { duration: 'PT3S' })], { mediaPresentationDuration: 'PT5S' });
  assert.deepEqual(Array.from(h.c.fromMpdXml('<MPD/>'), p => p.durationSec), [2, 3]);
});
test('unknown Period boundaries do not attach the complete MPD duration to each clip', () => {
  const h = harness([period('p1'), period('p2')], { mediaPresentationDuration: 'PT4S' });
  assert.deepEqual(Array.from(h.c.fromMpdXml('<MPD/>'), p => p.durationSec), [undefined, undefined]);
});
test('audio quality is chosen within a Period even when another Period offers higher bitrate', () => {
  const p1 = period('p1', { duration: 'PT2S' });
  const best = representation('p1-best-audio', 'audio', 256000);
  best.parentNode = p1;
  p1.children.push(best);
  const h = harness([p1, period('p2', { duration: 'PT2S' })], { mediaPresentationDuration: 'PT4S' });
  const pairs = h.c.fromMpdXml('<MPD/>');
  assert.equal(pairs[0].audioUrl, 'https://fixture.fbcdn.net/p1-best-audio.m4a');
  assert.equal(pairs[1].audioUrl, 'https://fixture.fbcdn.net/p2-audio.m4a');
  assert.deepEqual(Array.from(pairs[1].trackUrls), ['https://fixture.fbcdn.net/p2-video.mp4', 'https://fixture.fbcdn.net/p2-audio.m4a']);
});
