// Offline interoperability check using generated color video and sine-wave audio.
// Requires existing ffmpeg and ffprobe; never reads accounts or external media.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const run = (process.env.FACESCRAP_REMUX_RUN || new Date().toISOString()).replace(/[^a-zA-Z0-9_-]/g, '_');
const output = path.join(__dirname, 'artifacts', `remux-${run}`);
const report = { scope: 'Offline synthetic MP4 interoperability; no browser, account or network.', results: [] };
const ffmpeg = process.env.FACESCRAP_FFMPEG || 'ffmpeg';
const ffprobe = process.env.FACESCRAP_FFPROBE || 'ffprobe';
function command(binary, args) {
  const result = spawnSync(binary, args, { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 2 ** 20 });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${path.basename(binary)}: ${result.stderr}`);
  return result.stdout;
}
async function main() {
  assert.equal(fs.existsSync(output), false, 'Use a unique run label; prior evidence is retained.');
  fs.mkdirSync(output, { recursive: true });
  const source = fs.readFileSync(path.join(root, 'offscreen/offscreen.js'), 'utf8');
  report.bundleSha256 = crypto.createHash('sha256').update(source).digest('hex');
  report.ffmpeg = command(ffmpeg, ['-version']).split('\n')[0];
  const start = source.indexOf('// src/shared/mp4-remux.ts');
  const end = source.indexOf('// src/shared/media-id.ts', start);
  assert.ok(start >= 0 && end > start);
  const context = vm.createContext({ Blob, TextEncoder, TextDecoder, Uint8Array, ArrayBuffer, DataView });
  vm.runInContext(source.slice(start, end), context);
  for (const fragmented of [false, true]) {
    const mode = fragmented ? 'fragmented' : 'flat';
    const video = path.join(output, `${mode}-video.mp4`);
    const audio = path.join(output, `${mode}-audio.m4a`);
    const flags = fragmented ? ['-movflags', '+frag_keyframe+empty_moov+default_base_moof'] : [];
    command(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30', '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '30', '-an', ...flags, video]);
    command(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '2', '-c:a', 'aac', '-b:a', '96k', '-vn', ...flags, audio]);
    const merged = await context.remux(new Blob([fs.readFileSync(video)]), new Blob([fs.readFileSync(audio)]));
    const target = path.join(output, `${mode}-merged.mp4`);
    fs.writeFileSync(target, Buffer.from(await merged.blob.arrayBuffer()));
    const probe = JSON.parse(command(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', target]));
    assert.deepEqual(probe.streams.map(s => s.codec_type).sort(), ['audio', 'video']);
    const v = probe.streams.find(s => s.codec_type === 'video');
    const a = probe.streams.find(s => s.codec_type === 'audio');
    assert.equal(v.codec_name, 'h264'); assert.equal(a.codec_name, 'aac');
    assert.equal(v.width, 320); assert.equal(v.height, 180);
    assert.ok(Number(probe.format.duration) >= 1.9 && Number(probe.format.duration) <= 2.15);
    assert.ok(Number(v.nb_frames) >= 55); assert.ok(Number(a.nb_frames) >= 90);
    command(ffmpeg, ['-v', 'error', '-xerror', '-i', target, '-f', 'null', '-']);
    report.results.push({ mode, passed: true, videoFrames: Number(v.nb_frames), audioFrames: Number(a.nb_frames), duration: Number(probe.format.duration), bytes: fs.statSync(target).size, decodedWithoutErrors: true });
  }
  report.completedAt = new Date().toISOString();
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
main().catch(error => { report.error = error.stack; if (fs.existsSync(output)) fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2)); console.error(error); process.exitCode = 1; });
