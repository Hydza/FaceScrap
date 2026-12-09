const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const source = fs.readFileSync(path.join(__dirname, '..', 'offscreen/offscreen.js'), 'utf8');
const remux = vm.createContext({ Blob, TextEncoder, Uint8Array });
vm.runInContext(source.slice(source.indexOf('// src/shared/mp4-remux.ts'), source.indexOf('// src/shared/media-id.ts')), remux);
const { box, fullBox, u32, concat } = remux;

function track(kind, id, samples, edits) {
  const stsd = fullBox('stsd', 0, 0, u32(1), box(kind === 'video' ? 'avc1' : 'mp4a'));
  const trackBytes = remux.trackBox({ kind, samples: samples.length ? samples : [{ size: 0, duration: 0, cts: 0, sync: true }], stsd, edits, timescale: 1000, width: 0, height: 0 }, id, 0, samples.length || 1,
    samples.length ? [{ track: 0, sampleCount: samples.length, outOffset: 8 }] : [], 0);
  if (!samples.length) {
    const table = Buffer.from(trackBytes.buffer, trackBytes.byteOffset, trackBytes.byteLength);
    table.writeUInt32BE(0, table.indexOf('stsz') + 12);
    table.writeUInt32BE(0, table.indexOf('stts') + 8);
  }
  return trackBytes;
}

function fragment(trafs) {
  const build = offset => box('moof', ...trafs.map((id, index) => box('traf',
    fullBox('tfhd', 0, 0x18, u32(id), u32(20), u32(1)),
    ...(!index ? [fullBox('trun', 0, 1, u32(1), u32(offset))] : []),
    fullBox('trun', 0, 0, u32(1)))));
  const moof = build(build(0).length + 8);
  return [moof, box('mdat', new Uint8Array(trafs.length > 1 ? [1, 2, 3] : [1, 2]))];
}

test('implicit offsets continue across runs and track fragments', async () => {
  const blob = new Blob(fragment([1, 2]));
  const parts = await remux.topLevelBoxes(blob);
  const samples = await remux.readFragmentedSamples(blob, parts.slice(0, 1), new Map());
  assert.deepEqual(Array.from(samples.get(1), sample => sample.offset), [parts[1].bodyStart, parts[1].bodyStart + 1]);
  assert.equal(samples.get(2)[0].offset, parts[1].bodyStart + 2);
});

test('a hybrid track preserves both its initial sample and following fragment', async () => {
  const initial = [{ offset: 8, size: 1, duration: 20, cts: 0, sync: true }];
  const input = new Blob([box('mdat', new Uint8Array([42])), box('moov', track('video', 1, initial)), ...fragment([1])]);
  const [video] = await remux.parseTracks(input);
  const bytes = await Promise.all(Array.from(video.samples, async sample => new Uint8Array(await input.slice(sample.offset, sample.offset + 1).arrayBuffer())[0]));
  assert.deepEqual(bytes, [42, 1, 2]);
});

test('fragment sample offsets must point into media data', async () => {
  const [moof, mdat] = fragment([1]);
  const bytes = Buffer.from(moof.buffer, moof.byteOffset, moof.byteLength);
  bytes.writeInt32BE(0, bytes.indexOf('trun') + 12);
  await assert.rejects(remux.parseTracks(new Blob([box('moov', track('video', 1, [])), moof, mdat])), /outside the MP4 media data/);
});

test('an oversized variable sample count is rejected before expansion', async () => {
  const table = (type, ...values) => fullBox(type, 0, 0, ...values.map(u32));
  const bytes = concat([table('stts', 0), table('stsc', 0), table('stco', 0), table('stsz', 0, 1_500_001)]);
  assert.throws(() => remux.readSampleTable(bytes, { bodyStart: 0, end: bytes.length }), /more than 1500000 samples/);
});

test('flattening an open-ended fragmented edit preserves the trim and resolves its duration', async () => {
  const edit = box('edts', fullBox('elst', 0, 0, u32(1), u32(0), u32(10), u32(65536)));
  const mvhd = fullBox('mvhd', 0, 0, u32(0), u32(0), u32(1000));
  const initTrack = kind => box('trak', concat([track(kind, 1, []).subarray(8), edit]));
  const input = kind => new Blob([box('moov', mvhd, initTrack(kind)), ...fragment([1])]);
  const result = await remux.remux(input('video'), input('audio'));
  assert.equal(result.durationSec, 0.03);
  const parsed = await remux.parseTracks(result.blob);
  for (const parsedTrack of parsed) {
    assert.equal(parsedTrack.edits[0].durationSec, 0.03);
    assert.equal(parsedTrack.edits[0].mediaTime, 10);
  }
});
