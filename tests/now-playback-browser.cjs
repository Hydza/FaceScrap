// Exercise the packaged panel with synthetic media in a fresh Chromium profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const source = path.resolve(process.env.FACESCRAP_PLAYBACK_SOURCE || root);
const run = (process.env.FACESCRAP_PLAYBACK_RUN || new Date().toISOString()).replace(/[^a-zA-Z0-9_-]/g, '_');
const output = path.join(__dirname, 'artifacts', `playback-${run}`);
const ffmpeg = process.env.FACESCRAP_FFMPEG || 'ffmpeg';
const fixture = 'https://preview-fixture.invalid/';
const cdn = 'https://scontent.fixture.fbcdn.net';
const cover = `${cdn}/cover.svg`;
const mediaUrl = file => `${cdn}/v/t39.30808-6/${file}?oe=7FFFFFFF&oh=PLAYBACK`;
const direct = mediaUrl('71001_12345_12345_n.mp4');
const split = mediaUrl('71002_12345_12345_n.mp4');
const audio = mediaUrl('71003_12345_12345_n.m4a');
const stuckVideo = mediaUrl('71004_12345_12345_n.mp4');
const stuckAudio = mediaUrl('71005_12345_12345_n.m4a');
const unavailable = mediaUrl('71006_12345_12345_n.mp4');
const item = (url, extras) => ({
  id: `asset:${new URL(url).pathname}`, url, kind: 'video', origin: 'graphql', source: 'highlight',
  width: 180, height: 320, durationSec: 4, thumbUrl: cover, ...extras,
});

function createFixtures() {
  const fullPath = path.join(output, 'full.mp4');
  const videoPath = path.join(output, 'video.mp4');
  const audioPath = path.join(output, 'audio.m4a');
  const encode = args => execFileSync(ffmpeg, ['-v', 'error', ...args], { windowsHide: true, stdio: 'pipe' });
  encode(['-f', 'lavfi', '-i', 'testsrc2=size=180x320:rate=15', '-f', 'lavfi', '-i', 'sine=frequency=600:sample_rate=44100',
    '-t', '4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', fullPath]);
  const fragmented = ['-c', 'copy', '-movflags', '+frag_keyframe+empty_moov+default_base_moof'];
  encode(['-i', fullPath, '-map', '0:v:0', ...fragmented, videoPath]);
  encode(['-i', fullPath, '-map', '0:a:0', ...fragmented, audioPath]);
  return new Map([[direct, fs.readFileSync(fullPath)], [split, fs.readFileSync(videoPath)], [audio, fs.readFileSync(audioPath)]]);
}

function serveMedia(route, body) {
  const range = /^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range || '');
  const headers = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes' };
  if (!range) return route.fulfill({ status: 200, headers, body });
  const first = Number(range[1]);
  const last = range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1;
  if (first > last) return route.fulfill({ status: 416, headers: { ...headers, 'Content-Range': `bytes */${body.length}` } });
  return route.fulfill({
    status: 206, headers: { ...headers, 'Content-Range': `bytes ${first}-${last}/${body.length}` },
    body: body.subarray(first, last + 1),
  });
}

async function main() {
  assert.ok(process.env.FACESCRAP_CHROME, 'Set FACESCRAP_CHROME to Chrome for Testing');
  assert.equal(fs.existsSync(output), false, 'Use a fresh FACESCRAP_PLAYBACK_RUN');
  fs.mkdirSync(output, { recursive: true });
  const media = createFixtures();
  const { chromium } = require(process.env.FACESCRAP_PLAYWRIGHT || 'playwright');
  const context = await chromium.launchPersistentContext('', {
    executablePath: process.env.FACESCRAP_CHROME, channel: 'chromium', headless: true,
    viewport: { width: 400, height: 900 },
    args: [`--disable-extensions-except=${source}`, `--load-extension=${source}`,
      '--host-resolver-rules=MAP scontent.fixture.fbcdn.net ~NOTFOUND, MAP preview-fixture.invalid ~NOTFOUND'],
  });
  const errors = [];
  const requested = [];
  let releaseTracks;
  const pendingTracks = new Promise(resolve => { releaseTracks = resolve; });
  try {
    await context.route('**/*', async route => {
      const url = route.request().url();
      if (url.startsWith('chrome-extension://') || url.startsWith('blob:')) return route.continue();
      if (url === fixture) return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Local fixture</title>' });
      if (url === cover) return route.fulfill({ contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="320"><rect width="180" height="320" fill="#2a6971"/></svg>' });
      if (media.has(url)) {
        requested.push(url);
        return serveMedia(route, media.get(url));
      }
      if (url === stuckVideo || url === stuckAudio) {
        requested.push(url);
        await pendingTracks;
        await route.abort().catch(() => {});
        return;
      }
      if (url === unavailable) return route.fulfill({ status: 403, body: 'Expired fixture' });
      if (url.endsWith('/favicon.ico')) return route.fulfill({ status: 204 });
      return route.abort();
    });
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 15000 });
    const tab = await context.newPage();
    await tab.goto(fixture);
    await tab.bringToFront();
    const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].id);
    const panel = await context.newPage();
    panel.setDefaultTimeout(4500);
    panel.on('pageerror', error => errors.push(error.message));
    await panel.goto(new URL('/sidepanel/sidepanel.html', worker.url()).href);
    await panel.locator('#consent-accept').click();
    await panel.waitForFunction(() => document.documentElement.dataset.boot === 'ready');
    await tab.bringToFront();
    await panel.waitForFunction(id => document.documentElement.dataset.trackedTab === String(id), tabId);
    await panel.bringToFront();

    async function seed(target) {
      await worker.evaluate(({ id, target }) => {
        target.addedAt = Date.now();
        return chrome.storage.session.set({
          [`media_${id}`]: [target],
          [`playing_${id}`]: { at: Date.now(), ids: [target.id], hasVideo: true },
        });
      }, { id: tabId, target });
    }
    const waitForDuration = text => panel.waitForFunction(expected => document.querySelector('#now-dur').textContent === expected, text);
    const play = panel.locator('#now-play');
    const video = panel.locator('#now-video');
    const directItem = item(direct, { dash: false });
    await seed(directItem);
    await panel.locator('#now-content').waitFor({ state: 'visible' });
    assert.deepEqual(requested, [], 'showing Now must only request the poster');
    await play.press('Enter');
    await panel.waitForFunction(() => document.querySelector('#now-video')?.currentTime > 0.2);
    assert.equal(await video.evaluate(el => el.controls && !el.paused && !el.muted), true);
    assert.ok(requested.includes(direct));
    assert.equal(await video.evaluate(el => el.webkitAudioDecodedByteCount > 0), true);
    await video.evaluate(el => { el.pause(); el.currentTime = 2; });
    await panel.waitForFunction(() => {
      const el = document.querySelector('#now-video');
      return el.paused && !el.seeking && Math.abs(el.currentTime - 2) < 0.1;
    });
    await seed({ ...directItem, durationSec: 5 });
    await waitForDuration('0:05');
    assert.equal(await video.evaluate(el => el.paused && Math.abs(el.currentTime - 2) < 0.1), true);
    await panel.screenshot({ path: path.join(output, 'inline-video.png') });

    await panel.locator('#views [data-view="library"]').click();
    assert.equal(await video.evaluate(el => el.paused && !el.hasAttribute('src')), true);
    await panel.locator('#views [data-view="now"]').click();
    await worker.evaluate(async () => {
      const { settings } = await chrome.storage.local.get('settings');
      await chrome.storage.local.set({ settings: { ...settings, directDownload: true } });
    });
    await seed(item(split, { dash: true, audioUrl: audio, durationSec: 6 }));
    await waitForDuration('0:06');
    await panel.waitForFunction(() => document.querySelector('#now-audio').classList.contains('is-muted'));
    await play.click();
    await panel.waitForFunction(() => {
      const el = document.querySelector('#now-video');
      return el.currentSrc.startsWith('blob:') && el.currentTime > 0.2 && el.webkitAudioDecodedByteCount > 0;
    }, undefined, { timeout: 15000 });
    assert.ok(requested.includes(split));
    assert.ok(requested.includes(audio));
    const blob = await video.evaluate(el => el.currentSrc);
    await seed(directItem);
    await play.waitFor({ state: 'visible' });
    assert.equal(await video.evaluate(el => el.paused && !el.hasAttribute('src')), true);
    const canReuseBlob = await panel.evaluate(url => fetch(url).then(() => true, () => false), blob);
    assert.equal(canReuseBlob, false, 'switching the Now item revokes the prepared preview');

    await seed(item(stuckVideo, { dash: true, audioUrl: stuckAudio, durationSec: 7 }));
    await waitForDuration('0:07');
    const [previewWorker] = await Promise.all([panel.waitForEvent('worker'), play.click()]);
    await panel.locator('#now-playback-status').waitFor({ state: 'visible' });
    await Promise.all([previewWorker.waitForEvent('close'), panel.locator('#views [data-view="library"]').click()]);
    releaseTracks();
    await panel.locator('#views [data-view="now"]').click();
    await play.waitFor({ state: 'visible' });
    assert.equal(await video.evaluate(el => !el.hasAttribute('src')), true);
    assert.equal(await panel.locator('#now-playback-status').isHidden(), true);

    await seed(item(unavailable, { dash: false, durationSec: 8 }));
    await waitForDuration('0:08');
    await play.click();
    await panel.locator('#now-playback-status').waitFor({ state: 'visible' });
    assert.match(await panel.locator('#now-playback-status').textContent(), /could not play/i);
    assert.equal(await play.isEnabled(), true);
    assert.equal(await video.evaluate(el => el.hidden && !el.hasAttribute('src')), true);
    assert.equal(await worker.evaluate(async () => (await chrome.downloads.search({})).length), 0);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ browser: context.browser().version(), direct: true, splitWithAudio: true,
      preparationCanceled: true, failedSourceCanRetry: true, downloads: 0, output }));
  } catch (error) {
    const panel = context.pages().find(page => page.url().includes('/sidepanel/sidepanel.html'));
    await panel?.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {});
    console.error({ errors, mediaRequests: requested.map(url => new URL(url).pathname) });
    throw error;
  } finally {
    releaseTracks();
    await context.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
