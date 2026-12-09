// Exercise shipped capture code with synthetic representations; no network.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const source = fs.readFileSync(path.join(__dirname, '..', 'page-hook.js'), 'utf8');
function between(first, after) {
  const start = source.indexOf(first), end = source.indexOf(after, start + first.length);
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end);
}
function captureHarness(dom) {
  const posted = [];
  const context = vm.createContext({ URL, URLSearchParams, TextEncoder, TextDecoder, atob, btoa, Date, setTimeout, clearTimeout, DOMParser: class { parseFromString() { return dom; } }, post: items => posted.push(...items), location: { pathname: '/', search: '' } });
  vm.runInContext(between('// src/shared/media-id.ts', '// src/shared/hook-attr.ts') + between('  var THUMB_KEYS =', '  var scanQueue ='), context);
  return { context, posted };
}
const video = 'https://fixture.fbcdn.net/12345.mp4';
const aac = 'https://fixture.fbcdn.net/audio.m4a';
const webmAudio = 'https://fixture.fbcdn.net/audio.webm';
const mp4Video = { base_url: video, mime_type: 'video/mp4', codecs: 'avc1.64002a', width: 320, height: 180, bandwidth: 500000 };
const aacAudio = { base_url: aac, mime_type: 'audio/mp4', codecs: 'mp4a.40.2', bandwidth: 96000 };
const opusWebm = { base_url: webmAudio, mime_type: 'audio/webm', codecs: 'opus', bandwidth: 128000 };
test('MP4 capture chooses compatible AAC despite a higher-bitrate WebM audio representation', async () => {
  const h = captureHarness();
  await h.context.processScan(JSON.stringify({ all_video_dash_prefetch_representations: [mp4Video, aacAudio, opusWebm] }), 'video', 'fixture');
  assert.equal(h.posted.length, 1);
  assert.equal(h.posted[0].url, video);
  assert.equal(h.posted[0].audioUrl, aac);
});
test('WebM video remains capturable for direct download without being sent to the MP4 remuxer', async () => {
  const h = captureHarness();
  const webmVideo = 'https://fixture.fbcdn.net/12345.webm';
  await h.context.processScan(JSON.stringify({ all_video_dash_prefetch_representations: [{ ...mp4Video, base_url: webmVideo, mime_type: 'video/webm', codecs: 'vp09.00.10.08' }, aacAudio, opusWebm] }), 'video', 'fixture');
  assert.equal(h.posted.length, 1);
  assert.equal(h.posted[0].url, webmVideo);
  assert.equal(h.posted[0].audioUrl, undefined);
});
test('a known WebM MIME overrides a misleading MP4 suffix', async () => {
  const h = captureHarness();
  await h.context.processScan(JSON.stringify({ all_video_dash_prefetch_representations: [mp4Video, { ...opusWebm, base_url: 'https://fixture.fbcdn.net/wrong.mp4' }] }), 'video', 'fixture');
  assert.equal(h.posted[0].audioUrl, undefined);
});
test('an unknown codec is not preferred over a compatible AAC description', async () => {
  const h = captureHarness();
  await h.context.processScan(JSON.stringify({ all_video_dash_prefetch_representations: [mp4Video, aacAudio, { base_url: 'https://fixture.fbcdn.net/unknown.m4a', mime_type: 'audio/mp4', codecs: 'made-up', bandwidth: 256000 }] }), 'video', 'fixture');
  assert.equal(h.posted[0].audioUrl, aac);
});
test('the highest-bitrate compatible MP4 audio is retained', async () => {
  const h = captureHarness();
  const best = 'https://fixture.fbcdn.net/best.m4a';
  await h.context.processScan(JSON.stringify({ all_video_dash_prefetch_representations: [mp4Video, aacAudio, { ...aacAudio, base_url: best, bandwidth: 192000 }, opusWebm] }), 'video', 'fixture');
  assert.equal(h.posted[0].audioUrl, best);
});
test('contentType-only representations with MP4 suffixes and known codecs can be merged', async () => {
  const h = captureHarness();
  await h.context.processScan(JSON.stringify({ all_video_dash_prefetch_representations: [{ ...mp4Video, mime_type: 'video' }, { ...aacAudio, mime_type: 'audio' }] }), 'video', 'fixture');
  assert.equal(h.posted[0].audioUrl, aac);
});
test('known MP4 video without codec metadata remains capturable for direct download', async () => {
  const h = captureHarness();
  const { codecs, ...withoutCodec } = mp4Video;
  await h.context.processScan(JSON.stringify({ all_video_dash_prefetch_representations: [withoutCodec, aacAudio] }), 'video', 'fixture');
  assert.equal(h.posted.length, 1);
  assert.equal(h.posted[0].url, video);
  assert.equal(h.posted[0].audioUrl, undefined);
});
class Element {
  constructor(tag, attrs = {}, children = [], textContent = '') {
    this.tag = tag; this.attrs = attrs; this.children = children; this.textContent = textContent;
    for (const child of children) child.parentNode = this;
  }
  getAttribute(key) { return this.attrs[key] ?? null; }
  getElementsByTagName(tag) {
    return this.children.flatMap(child => [...(child.tag === tag ? [child] : []), ...child.getElementsByTagName(tag)]);
  }
}
test('MPD representations inherit MIME/codecs and choose compatible audio', async () => {
  const representation = (url, bandwidth) => new Element('Representation', { bandwidth: String(bandwidth), width: '320', height: '180' }, [new Element('BaseURL', {}, [], url)]);
  // Native DOMParser is the browser boundary. This fixture supplies its parsed
  // tree; capture, inheritance and representation selection run from the bundle.
  const dom = new Element('#document', {}, [new Element('MPD', { mediaPresentationDuration: 'PT2S' }, [new Element('Period', {}, [
    new Element('AdaptationSet', { mimeType: 'video/mp4', codecs: 'avc1.64002a' }, [representation(video, 500000)]),
    new Element('AdaptationSet', { mimeType: 'audio/mp4', codecs: 'mp4a.40.2' }, [representation(aac, 96000)]),
    new Element('AdaptationSet', { mimeType: 'audio/webm', codecs: 'opus' }, [representation(webmAudio, 128000)]),
  ])])]);
  const h = captureHarness(dom);
  await h.context.processScan(JSON.stringify({ dash_manifest: '<MPD mediaPresentationDuration="PT2S"><Period></Period></MPD>' }), 'video', 'fixture');
  assert.equal(h.posted.length, 1);
  assert.equal(h.posted[0].audioUrl, aac);
  assert.equal(h.posted[0].durationSec, 2);
});
