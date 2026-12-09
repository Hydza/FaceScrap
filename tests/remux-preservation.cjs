// Offline remux regression: generated H.264/AAC, display transforms and quality.
// Uses existing FFmpeg/ffprobe. No browser, account, external media or network.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const run = (process.env.FACESCRAP_PRESERVATION_RUN || new Date().toISOString()).replace(/[^a-zA-Z0-9_-]/g, '_');
const output = path.join(__dirname, 'artifacts', `remux-preservation-${run}`);
const report = { scope: 'Offline synthetic MP4 transform/quality preservation; no network.', results: [] };
const ffmpeg = process.env.FACESCRAP_FFMPEG || 'ffmpeg';
const ffprobe = process.env.FACESCRAP_FFPROBE || 'ffprobe';
function command(binary, args) {
  const r = spawnSync(binary, args, { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 2 ** 20 });
  if (r.error) throw r.error;
  assert.equal(r.status, 0, `${path.basename(binary)}: ${r.stderr}`);
  return r.stdout;
}
function boxes(bytes, start = 0, end = bytes.length) {
  const result = [];
  for (let at = start; at + 8 <= end;) {
    const size = bytes.readUInt32BE(at);
    assert.ok(size >= 8 && at + size <= end, 'Generated fixture has complete 32-bit boxes');
    result.push({ type: bytes.toString('ascii', at + 4, at + 8), start: at, body: at + 8, end: at + size });
    at += size;
  }
  return result;
}
function makeBox(type, body) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(body.length + 8);
  header.write(type, 4, 'ascii');
  return Buffer.concat([header, body]);
}
function tkhdV1(bytes) {
  return Buffer.concat(boxes(bytes).map(box => {
    const body = bytes.subarray(box.body, box.end);
    if (box.type === 'moov' || box.type === 'trak') return makeBox(box.type, tkhdV1(body));
    if (box.type !== 'tkhd') return bytes.subarray(box.start, box.end);
    assert.equal(body[0], 0);
    const wide = value => Buffer.concat([Buffer.alloc(4), value]);
    const versionFlags = Buffer.from(body.subarray(0, 4));
    versionFlags[0] = 1;
    return makeBox('tkhd', Buffer.concat([versionFlags, wide(body.subarray(4, 8)), wide(body.subarray(8, 12)), body.subarray(12, 20), wide(body.subarray(20, 24)), body.subarray(24)]));
  }));
}
function videoHeader(bytes) {
  const moov = boxes(bytes).find(b => b.type === 'moov');
  const trak = boxes(bytes, moov.body, moov.end).find(b => b.type === 'trak');
  const tkhd = boxes(bytes, trak.body, trak.end).find(b => b.type === 'tkhd');
  const body = bytes.subarray(tkhd.body, tkhd.end);
  const matrixAt = body[0] === 1 ? 52 : 40;
  return { version: body[0], matrix: body.subarray(matrixAt, matrixAt + 36).toString('hex'), width: body.readUInt32BE(matrixAt + 36), height: body.readUInt32BE(matrixAt + 40) };
}
function probe(file) {
  return JSON.parse(command(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]));
}
function videoPackets(file) {
  return JSON.parse(command(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_packets', '-show_entries', 'packet=data_hash', '-show_data_hash', 'sha256', '-of', 'json', file])).packets.map(p => p.data_hash);
}
async function main() {
  assert.equal(fs.existsSync(output), false, 'Choose a unique run label; previous evidence is preserved.');
  fs.mkdirSync(output, { recursive: true });
  const source = fs.readFileSync(path.join(root, 'offscreen/offscreen.js'), 'utf8');
  report.bundleSha256 = crypto.createHash('sha256').update(source).digest('hex');
  report.ffmpeg = command(ffmpeg, ['-version']).split('\n')[0];
  const start = source.indexOf('// src/shared/mp4-remux.ts');
  const end = source.indexOf('// src/shared/media-id.ts', start);
  assert.ok(start >= 0 && end > start);
  const context = vm.createContext({ Blob, TextEncoder, TextDecoder, Uint8Array, ArrayBuffer, DataView, URL, AbortController, DOMException, setTimeout, clearTimeout });
  vm.runInContext(source.slice(start, end), context);
  const fetchEnd = source.indexOf('// src/offscreen/offscreen.ts', end);
  assert.ok(fetchEnd > end);
  vm.runInContext(source.slice(end, fetchEnd), context);
  const hookSource = fs.readFileSync(path.join(root, 'page-hook.js'), 'utf8');
  report.hookSha256 = crypto.createHash('sha256').update(hookSource).digest('hex');
  const hookStart = hookSource.indexOf('// src/shared/media-id.ts');
  const hookEnd = hookSource.indexOf('// src/shared/hook-attr.ts', hookStart);
  assert.ok(hookStart >= 0 && hookEnd > hookStart);
  const hook = vm.createContext({ URL, URLSearchParams, TextEncoder, TextDecoder, atob, btoa, Date, setTimeout, clearTimeout });
  vm.runInContext(hookSource.slice(hookStart, hookEnd), hook);
  const plain = path.join(output, 'video.mp4');
  const rotated = path.join(output, 'rotated-v0.mp4');
  const audio = path.join(output, 'audio.m4a');
  command(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30', '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '30', '-an', plain]);
  command(ffmpeg, ['-v', 'error', '-display_rotation', '90', '-i', plain, '-c', 'copy', rotated]);
  command(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '2', '-c:a', 'aac', '-b:a', '96k', '-vn', audio]);
  const v0bytes = fs.readFileSync(rotated);
  const top = boxes(v0bytes);
  assert.ok(top.find(b => b.type === 'mdat').start < top.find(b => b.type === 'moov').start, 'Conversion leaves media offsets intact because moov follows mdat');
  const v1 = path.join(output, 'rotated-v1.mp4');
  fs.writeFileSync(v1, tkhdV1(v0bytes));
  for (const input of [rotated, v1]) {
    const inputBytes = fs.readFileSync(input);
    const entry = { version: videoHeader(inputBytes).version, input: path.basename(input), passed: false };
    report.results.push(entry);
    const inputProbe = probe(input);
    const inputVideo = inputProbe.streams.find(s => s.codec_type === 'video');
    assert.equal(inputVideo.side_data_list.find(s => s.rotation !== undefined).rotation, 90);
    command(ffmpeg, ['-v', 'error', '-xerror', '-i', input, '-f', 'null', '-']);
    const merged = await context.remux(new Blob([inputBytes]), new Blob([fs.readFileSync(audio)]));
    const target = path.join(output, `merged-v${entry.version}.mp4`);
    const outputBytes = Buffer.from(await merged.blob.arrayBuffer());
    fs.writeFileSync(target, outputBytes);
    entry.inputHeader = videoHeader(inputBytes);
    entry.outputHeader = videoHeader(outputBytes);
    assert.equal(entry.outputHeader.matrix, entry.inputHeader.matrix, 'Remux must preserve the exact input display matrix');
    assert.equal(entry.outputHeader.width, entry.inputHeader.width, 'Presentation width must be preserved');
    assert.equal(entry.outputHeader.height, entry.inputHeader.height, 'Presentation height must be preserved');
    const outputProbe = probe(target);
    const outputVideo = outputProbe.streams.find(s => s.codec_type === 'video');
    assert.equal(outputVideo.side_data_list.find(s => s.rotation !== undefined).rotation, 90);
    assert.equal(outputVideo.width, inputVideo.width);
    assert.equal(outputVideo.height, inputVideo.height);
    assert.equal(outputVideo.codec_name, inputVideo.codec_name);
    assert.deepEqual(videoPackets(target), videoPackets(input), 'Encoded video packets must be preserved without transcoding');
    command(ffmpeg, ['-v', 'error', '-xerror', '-i', target, '-f', 'null', '-']);
    entry.passed = true;
    entry.rotation = 90;
    entry.videoFrames = Number(outputVideo.nb_frames);
    entry.packetHashesPreserved = true;
    entry.decodedWithoutErrors = true;
  }
  const webmAudio = path.join(output, 'higher-bitrate-opus.webm');
  command(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=48000', '-t', '2', '-c:a', 'libopus', '-b:a', '128k', '-vn', webmAudio]);
  const videoUrl = 'https://fixture.fbcdn.net/12345.mp4';
  const aacUrl = 'https://fixture.fbcdn.net/aac.m4a';
  const opusUrl = 'https://fixture.fbcdn.net/opus.webm';
  const pair = hook.fromPrefetchReps([
    { base_url: videoUrl, mime_type: 'video/mp4', codecs: 'avc1.64002a', width: 320, height: 180, bandwidth: 500000 },
    { base_url: aacUrl, mime_type: 'audio/mp4', codecs: 'mp4a.40.2', bandwidth: 96000 },
    { base_url: opusUrl, mime_type: 'audio/webm', codecs: 'opus', bandwidth: 128000 },
  ])[0];
  const linked = { mode: 'capture-fetch-remux-mixed-containers', passed: false, selectedAudio: pair.audioUrl };
  report.results.push(linked);
  const requested = [];
  const files = new Map([[videoUrl, plain], [aacUrl, audio], [opusUrl, webmAudio]]);
  const fetched = await context.fetchDashTracks(pair.videoUrl, pair.audioUrl, () => {}, () => {}, { fetch: async url => {
    assert.ok(files.has(url), 'Only fixture URLs can be fetched');
    requested.push(url);
    const bytes = fs.readFileSync(files.get(url));
    return new Response(bytes, { status: 200, headers: { 'Content-Length': String(bytes.length) } });
  } });
  assert.equal(pair.audioUrl, aacUrl, 'Capture must select the compatible AAC despite higher-bitrate WebM');
  const merged = await context.remux(...fetched);
  const target = path.join(output, 'captured-compatible-merged.mp4');
  fs.writeFileSync(target, Buffer.from(await merged.blob.arrayBuffer()));
  const linkedProbe = probe(target);
  assert.deepEqual(linkedProbe.streams.map(s => s.codec_type).sort(), ['audio', 'video']);
  assert.equal(linkedProbe.streams.find(s => s.codec_type === 'audio').codec_name, 'aac');
  assert.equal(linkedProbe.streams.find(s => s.codec_type === 'video').codec_name, 'h264');
  assert.deepEqual(videoPackets(target), videoPackets(plain));
  command(ffmpeg, ['-v', 'error', '-xerror', '-i', target, '-f', 'null', '-']);
  linked.passed = true;
  linked.requested = requested;
  linked.decodedWithoutErrors = true;
  linked.packetHashesPreserved = true;
  report.completedAt = new Date().toISOString();
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
main().catch(error => { report.error = error.stack; if (fs.existsSync(output)) fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); console.error(error); process.exitCode = 1; });
