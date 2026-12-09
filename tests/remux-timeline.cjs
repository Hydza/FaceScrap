// Offline synthetic integration for presentation timelines and full packet preservation.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const run = (process.env.FACESCRAP_TIMELINE_RUN || new Date().toISOString()).replace(/[^a-zA-Z0-9_-]/g, '_');
const output = path.join(__dirname, 'artifacts', `remux-timeline-${run}`);
const report = { scope: 'Synthetic local presentation timeline and packet preservation; no network.', results: [] };
const ffmpeg = process.env.FACESCRAP_FFMPEG || 'ffmpeg';
const ffprobe = process.env.FACESCRAP_FFPROBE || 'ffprobe';
function command(binary, args) {
  const r = spawnSync(binary, args, { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 2 ** 20 });
  if (r.error) throw r.error;
  assert.equal(r.status, 0, `${path.basename(binary)}: ${r.stderr}`);
  return r.stdout;
}
function probe(file) { return JSON.parse(command(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file])); }
function packets(file, selector) {
  return JSON.parse(command(ffprobe, ['-v', 'error', '-select_streams', selector, '-show_packets', '-show_entries', 'packet=data_hash', '-show_data_hash', 'sha256', '-of', 'json', file])).packets.map(p => p.data_hash);
}
function packetEnd(file, selector) {
  const values = JSON.parse(command(ffprobe, ['-v', 'error', '-select_streams', selector, '-show_packets', '-show_entries', 'packet=pts_time,duration_time', '-of', 'json', file])).packets;
  return Math.max(...values.map(packet => Number(packet.pts_time) + Number(packet.duration_time)));
}
function boxes(bytes, start = 0, end = bytes.length) {
  const result = [];
  for (let at = start; at + 8 <= end;) {
    const size = bytes.readUInt32BE(at);
    assert.ok(size >= 8 && at + size <= end);
    result.push({ type: bytes.toString('ascii', at + 4, at + 8), body: at + 8, end: at + size });
    at += size;
  }
  return result;
}
function movieDuration(file) {
  const bytes = fs.readFileSync(file);
  const moov = boxes(bytes).find(b => b.type === 'moov');
  const mvhd = boxes(bytes, moov.body, moov.end).find(b => b.type === 'mvhd');
  assert.equal(bytes[mvhd.body], 0);
  return bytes.readUInt32BE(mvhd.body + 16) / bytes.readUInt32BE(mvhd.body + 12);
}
function editListsV1(bytes) {
  const makeBox = (type, body) => {
    const header = Buffer.alloc(8);
    header.writeUInt32BE(body.length + 8); header.write(type, 4, 'ascii');
    return Buffer.concat([header, body]);
  };
  return Buffer.concat(boxes(bytes).map(b => {
    const body = bytes.subarray(b.body, b.end);
    if (['moov', 'trak', 'edts'].includes(b.type)) return makeBox(b.type, editListsV1(body));
    if (b.type !== 'elst') return bytes.subarray(b.body - 8, b.end);
    assert.equal(body[0], 0);
    const count = body.readUInt32BE(4);
    assert.equal(body.length, 8 + count * 12);
    const head = Buffer.from(body.subarray(0, 8)); head[0] = 1;
    const entries = [];
    for (let i = 0; i < count; i++) {
      const at = 8 + i * 12;
      const mediaHigh = Buffer.alloc(4);
      mediaHigh.writeInt32BE(body.readInt32BE(at + 4) < 0 ? -1 : 0);
      entries.push(Buffer.alloc(4), body.subarray(at, at + 4), mediaHigh, body.subarray(at + 4, at + 12));
    }
    return makeBox('elst', Buffer.concat([head, ...entries]));
  }));
}
async function main() {
  assert.equal(fs.existsSync(output), false, 'Choose a unique run label; preserve previous evidence.');
  fs.mkdirSync(output, { recursive: true });
  const source = fs.readFileSync(path.join(root, 'offscreen/offscreen.js'), 'utf8');
  report.bundleSha256 = crypto.createHash('sha256').update(source).digest('hex');
  report.ffmpeg = command(ffmpeg, ['-version']).split('\n')[0];
  const start = source.indexOf('// src/shared/mp4-remux.ts');
  const end = source.indexOf('// src/shared/media-id.ts', start);
  assert.ok(start >= 0 && end > start);
  const c = vm.createContext({ Blob, TextEncoder, TextDecoder, Uint8Array, ArrayBuffer, DataView });
  vm.runInContext(source.slice(start, end), c);
  const video2 = path.join(output, 'video-2s.mp4');
  const video3 = path.join(output, 'video-3s.mp4');
  const audio2 = path.join(output, 'audio-2s.m4a');
  const audio3 = path.join(output, 'audio-3s.m4a');
  const delayed = path.join(output, 'delayed-audio.m4a');
  const delayedV1 = path.join(output, 'delayed-audio-elst-v1.m4a');
  const fragmentedVideo = path.join(output, 'fragmented-video.mp4');
  const fragmentedAudio = path.join(output, 'fragmented-audio.m4a');
  for (const [file, seconds] of [[video2, '2'], [video3, '3']]) command(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30', '-t', seconds, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '30', '-an', file]);
  for (const [file, seconds] of [[audio2, '2'], [audio3, '3']]) command(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', seconds, '-c:a', 'aac', '-b:a', '96k', '-vn', file]);
  command(ffmpeg, ['-v', 'error', '-itsoffset', '1', '-i', audio2, '-c', 'copy', delayed]);
  const delayedBytes = fs.readFileSync(delayed);
  const delayedBoxes = boxes(delayedBytes);
  assert.ok(delayedBoxes.find(b => b.type === 'mdat').body < delayedBoxes.find(b => b.type === 'moov').body, 'Version-one edit conversion must leave media offsets unchanged');
  fs.writeFileSync(delayedV1, editListsV1(delayedBytes));
  const fragmentFlags = ['-movflags', '+frag_keyframe+empty_moov+default_base_moof'];
  command(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30', '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '30', '-an', ...fragmentFlags, fragmentedVideo]);
  command(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '2', '-c:a', 'aac', '-b:a', '96k', '-vn', ...fragmentFlags, fragmentedAudio]);
  const cases = [
    { mode: 'delayed-audio-matching-presentation', video: video3, audio: delayed, seconds: 3, videoFrames: 90, audioStart: 0.978667, audioEnd: 3 },
    { mode: 'genuinely-shorter-audio', video: video3, audio: audio2, seconds: 3, videoFrames: 90, audioStart: 0, audioEnd: 2 },
    { mode: 'aac-priming', video: video2, audio: audio2, seconds: 2, videoFrames: 60, audioStart: 0, audioEnd: 2 },
    { mode: 'genuinely-longer-audio', video: video2, audio: audio3, seconds: 3, videoFrames: 60, audioStart: 0, audioEnd: 3 },
    { mode: 'version-one-edit-list', video: video3, audio: delayedV1, seconds: 3, videoFrames: 90, audioStart: 0.978667, audioEnd: 3 },
    { mode: 'fragmented-composition-offsets', video: fragmentedVideo, audio: fragmentedAudio, seconds: 2.067, videoFrames: 60, audioStart: 0, audioEnd: 2.021333, checkPacketEnd: true },
  ];
  for (const fixture of cases) {
    const entry = { mode: fixture.mode, passed: false, expectedPresentationSec: fixture.seconds };
    report.results.push(entry);
    if (fixture.checkPacketEnd) {
      entry.inputLastVideoPresentationSec = packetEnd(fixture.video, 'v:0');
      assert.ok(Math.abs(entry.inputLastVideoPresentationSec - 2.066667) <= 0.000002, 'Independent ffprobe packets must confirm the composition offset extends presentation');
    }
    command(ffmpeg, ['-v', 'error', '-xerror', '-i', fixture.video, '-f', 'null', '-']);
    command(ffmpeg, ['-v', 'error', '-xerror', '-i', fixture.audio, '-f', 'null', '-']);
    const merged = await c.remux(new Blob([fs.readFileSync(fixture.video)]), new Blob([fs.readFileSync(fixture.audio)]));
    const target = path.join(output, `${fixture.mode}-merged.mp4`);
    fs.writeFileSync(target, Buffer.from(await merged.blob.arrayBuffer()));
    const result = probe(target);
    const v = result.streams.find(s => s.codec_type === 'video');
    const a = result.streams.find(s => s.codec_type === 'audio');
    Object.assign(entry, { returnedDurationSec: merged.durationSec, movieDurationSec: movieDuration(target), videoFrames: Number(v.nb_frames), audioFrames: Number(a.nb_frames), audioStartSec: Number(a.start_time), audioEndSec: Number(a.start_time) + Number(a.duration) });
    assert.equal(merged.durationSec, fixture.seconds, 'Returned UI metadata must reflect the longest presentation timeline');
    assert.equal(movieDuration(target), fixture.seconds, 'Movie header must reflect presentation time, including empty edits');
    if (fixture.checkPacketEnd) assert.ok(movieDuration(target) >= packetEnd(target, 'v:0'), 'Movie header must reach the last presented video frame');
    assert.equal(Number(v.nb_frames), fixture.videoFrames, 'No video frame may be lost when joining the complete tracks');
    assert.ok(Math.abs(Number(a.start_time) - fixture.audioStart) <= 0.001, 'Empty edit/priming start must be preserved');
    assert.ok(Math.abs(Number(a.start_time) + Number(a.duration) - fixture.audioEnd) <= 0.001, 'Audio presentation end must be preserved');
    assert.deepEqual(packets(target, 'v:0'), packets(fixture.video, 'v:0'), 'Every encoded video packet must remain identical');
    assert.deepEqual(packets(target, 'a:0'), packets(fixture.audio, 'a:0'), 'Every encoded audio packet, including priming, must remain identical');
    command(ffmpeg, ['-v', 'error', '-xerror', '-i', target, '-f', 'null', '-']);
    entry.packetHashesPreserved = true;
    entry.decodedWithoutErrors = true;
    entry.passed = true;
  }
  report.completedAt = new Date().toISOString();
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
main().catch(error => { report.error = error.stack; if (fs.existsSync(output)) fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); console.error(error.stack); process.exitCode = 1; });
