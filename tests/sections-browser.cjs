// Synthetic Facebook section integration. Every HTTP(S) request is intercepted.
// Uses an existing Playwright install and a fresh Chrome for Testing profile.
// FACESCRAP_SECTION_RUN labels retained evidence; failed cases still write JSON.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const source = path.resolve(process.env.FACESCRAP_SECTION_SOURCE || root);
const output = path.join(__dirname, 'artifacts');
const run = (process.env.FACESCRAP_SECTION_RUN || new Date().toISOString().replace(/[:.]/g, '-')).replace(/[^a-zA-Z0-9_-]/g, '_');
const reportPath = path.join(output, `section-${run}.json`);
const snapshot = path.join(output, `section-snapshot-${run}`);
const report = { run, startedAt: new Date().toISOString(), scope: 'Synthetic intercepted Facebook/fbcdn; no account, real media downloads or production traffic.', results: [], errors: [], requests: { facebook: 0, fbcdn: 0, blocked: [] } };
const sources = ['manifest.json', 'content.js', 'content-recovery.js', 'page-hook.js', 'service-worker.js', 'sidepanel/sidepanel.js', 'offscreen/offscreen.js'];
const hashes = base => Object.fromEntries(sources.map(file => [file, crypto.createHash('sha256').update(fs.readFileSync(path.join(base, file))).digest('hex')]));
const save = () => fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const mediaUrl = (name, kind = 'jpg') => `https://scontent.fixture.fbcdn.net/v/t39.30808-6/${name}.${kind}?oe=7FFFFFFF&oh=SECTION_${name}`;
const sections = [
  ['home', '/', 'video'], ['profile', '/profile.php?id=7001', 'video'], ['page', '/FixturePage/', 'video'],
  ['group', '/groups/7002/', 'video'], ['photo', '/photo.php?fbid=7003&set=a.7004', 'video'],
  ['photos', '/FixturePage/photos/', 'video'], ['album', '/media/set/?set=a.7004', 'video'],
  ['videos', '/FixturePage/videos/7005/', 'video'], ['watch', '/watch/?v=7006', 'video'],
  ['reel', '/reel/7007/', 'reel'], ['stories', '/stories/7008/7009/', 'story'],
  ['highlights', '/stories/highlights/7010/', 'highlight'], ['marketplace', '/marketplace/item/7011/', 'video'],
].map(([name, route, source]) => ({ name, route, source }));

function graphql(section, stage) {
  if (section === 'rich' || section === 'guarded') {
    const video = mediaUrl(`${section}_shared_video`, 'mp4');
    return { data: { plain: { playable_url: video }, detailed: {
      preferred_thumbnail: { uri: mediaUrl(`${section}_thumbnail`) },
      all_video_dash_prefetch_representations: [
        { base_url: video, mime_type: 'video/mp4', codecs: 'avc1.64002a', width: 1920, height: 1080 },
        { base_url: mediaUrl(`${section}_shared_audio`, 'm4a'), mime_type: 'audio/mp4', codecs: 'mp4a.40.2' },
      ],
    } } };
  }
  return { data: { media: {
    playable_url: mediaUrl(`${section}_${stage}_video`, 'mp4'),
    audio_url: mediaUrl(`${section}_${stage}_audio`, 'm4a'),
    image: { uri: mediaUrl(`${section}_${stage}_image`), width: 640, height: 480 },
  } } };
}
function html(section) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Section ${section.name}</title>
  <style>body{margin:0;background:#eef2f5;min-height:100vh;font:16px sans-serif}main{height:100vh;display:grid;place-items:center}article{width:640px;height:480px}#live{width:640px;height:480px;object-fit:contain}#lazy{position:absolute;top:1100px;width:640px;height:480px}h1{position:absolute;top:0;left:10px;font-size:20px}</style>
  <script type="application/json">${JSON.stringify(graphql(section.name, 'initial'))}</script></head>
  <body><h1>${section.name}</h1><main><article><img id="live" width="640" height="480" src="${mediaUrl(`${section.name}_dom`)}"></article></main><img id="lazy" width="640" height="480"></body></html>`;
}

async function main() {
  fs.mkdirSync(output, { recursive: true });
  let context;
  try {
    assert.ok(process.env.FACESCRAP_CHROME, 'Set FACESCRAP_CHROME to Chrome for Testing.');
    const { chromium } = require(process.env.FACESCRAP_PLAYWRIGHT || 'playwright');
    assert.equal(fs.existsSync(snapshot), false, 'Use a fresh FACESCRAP_SECTION_RUN; evidence is never overwritten.');
    fs.mkdirSync(snapshot);
    for (const item of ['manifest.json', 'content.js', 'content-recovery.js', 'page-hook.js', 'service-worker.js', '_locales', 'icons', 'rules', 'offscreen', 'sidepanel']) {
      fs.cpSync(path.join(source, item), path.join(snapshot, item), { recursive: true });
    }
    report.sourceHashes = hashes(snapshot);
    report.source = path.relative(root, source).replaceAll('\\', '/');
    report.runnerHash = crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex');
    report.workspaceHashesAtStart = hashes(root);
    report.snapshot = path.relative(root, snapshot).replaceAll('\\', '/');
    report.manifest = JSON.parse(fs.readFileSync(path.join(snapshot, 'manifest.json'), 'utf8'));
    report.node = process.version;
    save();
    context = await chromium.launchPersistentContext('', {
      executablePath: process.env.FACESCRAP_CHROME, channel: 'chromium', headless: true,
      viewport: { width: 1280, height: 900 },
      args: [`--disable-extensions-except=${snapshot}`, `--load-extension=${snapshot}`],
    });
    report.browser = context.browser().version();
    report.browserTarget = fs.readFileSync(path.join(root, '.cft-version'), 'utf8').trim();
    if (process.env.FACESCRAP_EXPECTED_CHROME) assert.equal(report.browser, process.env.FACESCRAP_EXPECTED_CHROME);
    context.on('page', page => {
      page.on('pageerror', error => report.errors.push({ url: page.url(), message: error.message }));
      page.on('console', message => { if (message.type() === 'error') report.errors.push({ url: page.url(), message: message.text(), type: 'console' }); });
    });
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.protocol === 'chrome-extension:') return route.continue();
      if (url.hostname === 'www.facebook.com') {
        report.requests.facebook++;
        if (url.pathname === '/favicon.ico') return route.fulfill({ status: 204 });
        if (url.pathname === '/api/graphql/') return route.fulfill({ contentType: 'application/json', body: (url.searchParams.get('section') === 'guarded' ? 'for (;;);' : '') + JSON.stringify(graphql(url.searchParams.get('section') || 'unknown', 'fetch')) });
        const section = sections.find(item => item.route === url.pathname + url.search);
        if (section) return route.fulfill({ contentType: 'text/html', body: html(section) });
      }
      if (url.hostname === 'scontent.fixture.fbcdn.net') {
        report.requests.fbcdn++;
        if (url.pathname.endsWith('.jpg')) return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="#247f90"/><circle cx="320" cy="240" r="90" fill="#dfac49"/></svg>' });
      }
      report.requests.blocked.push(request.url());
      return route.abort();
    });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 15000 });
    worker.on('close', () => { report.workerClosed = true; });
    const consentPanel = await context.newPage();
    await consentPanel.goto(`chrome-extension://${new URL(worker.url()).hostname}/sidepanel/sidepanel.html`);
    await consentPanel.waitForFunction(() => document.documentElement.dataset.boot !== 'pending');
    assert.equal(await consentPanel.locator('html').getAttribute('data-boot'), 'consent');
    await consentPanel.locator('#consent-accept').click();
    await consentPanel.waitForFunction(() => document.documentElement.dataset.boot === 'ready');
    const consent = await worker.evaluate(async () => ({ receipt: (await chrome.storage.local.get('privacyConsent')).privacyConsent, rules: await chrome.declarativeNetRequest.getEnabledRulesets(), scripts: (await chrome.scripting.getRegisteredContentScripts()).map(script => script.id).sort() }));
    assert.equal(consent.receipt.version, 1);
    assert.deepEqual(consent.rules, ['fbcdn_referer']);
    assert.deepEqual(consent.scripts, ['facescrap-content', 'facescrap-hook']);
    report.results.push({ name: 'Explicit panel consent enables section fixtures', pass: true, detail: consent });
    save();
    await consentPanel.close();
    const page = await context.newPage();
    const readState = async () => worker.evaluate(async currentUrl => {
      const tab = (await chrome.tabs.query({})).find(item => item.url === currentUrl);
      if (!tab) return { media: [], playing: null };
      const state = await chrome.storage.session.get([`media_${tab.id}`, `playing_${tab.id}`]);
      return { tabId: tab.id, media: state[`media_${tab.id}`] || [], playing: state[`playing_${tab.id}`] || null };
    }, page.url());
    const waitState = async (predicate, timeout = 4500) => {
      const deadline = Date.now() + timeout;
      let state;
      do { state = await readState(); if (predicate(state)) return state; await delay(100); } while (Date.now() < deadline);
      return state;
    };
    const check = async (name, operation) => {
      const started = Date.now();
      try {
        const detail = await operation();
        report.results.push({ name, pass: true, durationMs: Date.now() - started, detail });
        console.log(`PASS ${name}`);
      } catch (error) {
        report.results.push({ name, pass: false, durationMs: Date.now() - started, error: error.message, state: await readState().catch(() => null) });
        console.log(`FAIL ${name}: ${error.message}`);
      }
      save();
    };
    const has = (state, name) => state.media.some(item => item.url === mediaUrl(name));
    for (const section of sections) {
      await page.goto(`https://www.facebook.com${section.route}`);
      await page.waitForFunction(() => document.querySelector('#live')?.naturalWidth === 640);
      await check(`${section.name}: initial DOM and document JSON`, async () => {
        const state = await waitState(value => has(value, `${section.name}_dom`) && has(value, `${section.name}_initial_image`));
        const expected = [`${section.name}_dom`, `${section.name}_initial_image`];
        assert.ok(expected.every(name => has(state, name)), `Missing ${expected.filter(name => !has(state, name)).join(', ')}`);
        const family = state.media.filter(item => item.url.includes(`/${section.name}_`));
        assert.ok(family.every(item => item.source === section.source), `Expected source ${section.source}: ${JSON.stringify(family.map(item => item.source))}`);
        assert.ok(state.media.some(item => item.url === mediaUrl(`${section.name}_initial_audio`, 'm4a') && item.kind === 'audio'), 'Initial JSON audio metadata missing');
        return { captured: family.map(item => ({ id: item.id, kind: item.kind, origin: item.origin, source: item.source })) };
      });
      await check(`${section.name}: lazy and recycled image plus GraphQL fetch`, async () => {
        await page.evaluate(({ name, lazy, recycled }) => {
          document.querySelector('#lazy').src = lazy;
          document.querySelector('#live').src = recycled;
          return fetch(`/api/graphql/?section=${name}`, { method: 'POST', body: 'fb_api_req_friendly_name=FaceScrapFixture' }).then(response => response.json());
        }, { name: section.name, lazy: mediaUrl(`${section.name}_lazy`), recycled: mediaUrl(`${section.name}_recycled`) });
        const expected = [`${section.name}_lazy`, `${section.name}_recycled`, `${section.name}_fetch_image`];
        const state = await waitState(value => expected.every(name => has(value, name)));
        assert.ok(expected.every(name => has(state, name)), `Missing ${expected.filter(name => !has(state, name)).join(', ')}`);
        const audio = state.media.find(item => item.url === mediaUrl(`${section.name}_fetch_audio`, 'm4a'));
        const video = state.media.find(item => item.url === mediaUrl(`${section.name}_fetch_video`, 'mp4'));
        assert.ok(audio?.kind === 'audio' && video?.kind === 'video', 'GraphQL audio/video metadata missing');
        return { expected, audio: audio.id, video: video.id, captured: state.media.length };
      });
    }
    await check('GraphQL same-resource enrichment retains DASH audio and resolution', async () => {
      await page.evaluate(() => fetch('/api/graphql/?section=rich', { method: 'POST', body: 'fb_api_req_friendly_name=FaceScrapRichFixture' }).then(response => response.json()));
      const state = await waitState(value => value.media.some(item => item.url === mediaUrl('rich_shared_video', 'mp4') && item.audioUrl === mediaUrl('rich_shared_audio', 'm4a')));
      const item = state.media.find(candidate => candidate.url === mediaUrl('rich_shared_video', 'mp4'));
      assert.ok(item, 'Plain video missing');
      assert.equal(item.audioUrl, mediaUrl('rich_shared_audio', 'm4a'), 'Later DASH metadata was lost after plain video capture');
      assert.equal(item.width, 1920); assert.equal(item.height, 1080); assert.equal(item.dash, true);
      return item;
    });
    await check('Guarded GraphQL JSON retains paired DASH audio and thumbnail', async () => {
      await page.evaluate(() => fetch('/api/graphql/?section=guarded', { method: 'POST', body: 'fb_api_req_friendly_name=FaceScrapGuardedFixture' }).then(response => response.text()));
      const state = await waitState(value => value.media.some(item => item.url === mediaUrl('guarded_shared_video', 'mp4') && item.audioUrl === mediaUrl('guarded_shared_audio', 'm4a')));
      const item = state.media.find(candidate => candidate.url === mediaUrl('guarded_shared_video', 'mp4'));
      assert.ok(item, 'Guarded JSON video missing');
      assert.equal(item.audioUrl, mediaUrl('guarded_shared_audio', 'm4a'));
      assert.equal(item.thumbUrl, mediaUrl('guarded_thumbnail'));
      assert.equal(item.height, 1080);
      return { audio: item.audioUrl, thumbnail: item.thumbUrl, height: item.height };
    });
    await check('Reused off-center video captures changed source and poster', async () => {
      await page.evaluate(({ videoUrl, poster }) => {
        const video = document.createElement('video');
        video.id = 'recycled-video'; video.preload = 'none';
        video.style.cssText = 'position:absolute;top:2200px;width:320px;height:240px';
        video.src = videoUrl; video.poster = poster;
        document.body.append(video);
      }, { videoUrl: mediaUrl('recycled_old', 'mp4'), poster: mediaUrl('recycled_poster_old') });
      const before = await waitState(value => value.media.some(item => item.url === mediaUrl('recycled_old', 'mp4')));
      assert.ok(before.media.some(item => item.url === mediaUrl('recycled_old', 'mp4')), 'Initial video missing');
      await page.evaluate(({ videoUrl, poster }) => {
        const video = document.querySelector('#recycled-video');
        video.src = videoUrl; video.poster = poster;
      }, { videoUrl: mediaUrl('recycled_new', 'mp4'), poster: mediaUrl('recycled_poster_new') });
      const after = await waitState(value => value.media.some(item => item.url === mediaUrl('recycled_new', 'mp4') && item.thumbUrl === mediaUrl('recycled_poster_new')));
      const item = after.media.find(candidate => candidate.url === mediaUrl('recycled_new', 'mp4'));
      assert.ok(item, 'Recycled video missing after src mutation');
      assert.equal(item.thumbUrl, mediaUrl('recycled_poster_new'));
      await page.locator('#recycled-video').evaluate(video => video.remove());
      return { url: item.url, thumbnail: item.thumbUrl };
    });
    // Two SPA viewer families share one document and must not confuse the active image.
    await page.goto('https://www.facebook.com/reel/7007/');
    await page.waitForFunction(() => document.querySelector('#live')?.naturalWidth === 640);
    await waitState(state => has(state, 'reel_dom'));
    await check('SPA reel to story retains captures and moves now-playing identity', async () => {
      const before = await waitState(state => state.playing?.ids?.some(id => id.includes('reel_dom')));
      assert.ok(before.playing?.ids?.some(id => id.includes('reel_dom')), 'Initial center image has no now-playing identity');
      await page.evaluate(url => {
        document.querySelector('#live').src = url;
        history.pushState({}, '', '/stories/7008/7009/');
      }, mediaUrl('spa_story_dom'));
      const state = await waitState(value => has(value, 'spa_story_dom') && value.playing?.ids?.some(id => id.includes('spa_story_dom')));
      assert.ok(has(state, 'reel_dom'), 'SPA discarded previous captures');
      assert.ok(has(state, 'spa_story_dom'), 'SPA failed to capture new image');
      assert.ok(state.playing?.ids?.some(id => id.includes('spa_story_dom')), 'SPA still identifies previous media');
      assert.ok(!state.playing.ids.some(id => id.includes('reel_dom')), 'Old reel leaked into story now-playing');
      assert.equal(state.playing.hasVideo, false);
      return { before: before.playing, after: state.playing, captured: state.media.length };
    });

    await page.goto('https://www.facebook.com/');
    await page.waitForFunction(() => document.querySelector('#live')?.naturalWidth === 640);
    await waitState(state => state.playing?.ids?.some(id => id.includes('home_dom')));
    await page.evaluate(async poster => {
      const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 180;
      const paint = canvas.getContext('2d'); paint.fillStyle = '#ca546d'; paint.fillRect(0, 0, 320, 180);
      const video = document.createElement('video'); video.id = 'synthetic-video'; video.muted = true; video.autoplay = true; video.poster = poster;
      video.style.cssText = 'position:fixed;right:10px;top:10px;width:240px;height:180px';
      const stream = canvas.captureStream(2); video.srcObject = stream; document.body.append(video); await video.play();
      window.__fixtureStream = stream; window.__fixtureCanvas = canvas;
    }, mediaUrl('sidebar_poster'));
    await check('Now-playing: center photo ignores playing sidebar video', async () => {
      await delay(1300);
      const state = await readState();
      assert.ok(state.playing?.ids?.some(id => id.includes('home_dom')), 'Center photo identity missing');
      assert.equal(state.playing.hasVideo, false, 'Side video changes center photo to hasVideo=true');
      assert.ok(!state.playing.ids.some(id => id.includes('sidebar_poster')), 'Sidebar identity leaked into photo');
      return state.playing;
    });
    await page.evaluate(() => {
      document.querySelector('main').remove();
      const video = document.querySelector('#synthetic-video');
      video.style.cssText = 'position:fixed;left:320px;top:210px;width:640px;height:480px;visibility:hidden';
      window.dispatchEvent(new Event('focus'));
    });
    await check('Now-playing: visibility-hidden video is not selected', async () => {
      const state = await waitState(value => value.playing?.hasVideo === false && value.playing.ids.length === 0);
      assert.equal(state.playing?.hasVideo, false, 'Invisible video remains active');
      assert.deepEqual(state.playing.ids, []);
      return state.playing;
    });
    await page.evaluate(() => {
      document.querySelector('#synthetic-video').style.visibility = 'visible';
      window.dispatchEvent(new Event('focus'));
    });
    await check('Now-playing: exposed center video is still selected', async () => {
      const state = await waitState(value => value.playing?.hasVideo === true && value.playing.ids.some(id => id.includes('sidebar_poster')));
      assert.equal(state.playing?.hasVideo, true, 'Visible center video was lost');
      assert.ok(state.playing.ids.some(id => id.includes('sidebar_poster')), 'Visible video poster identity missing');
      return state.playing;
    });
    await page.evaluate(() => {
      const controls = document.createElement('div'); controls.id = 'fixture-controls';
      controls.style.cssText = 'position:fixed;left:320px;top:210px;width:640px;height:480px;background:transparent;z-index:10000;pointer-events:auto';
      document.body.append(controls); window.dispatchEvent(new Event('focus'));
    });
    await check('Now-playing: transparent sibling controls do not hide the video', async () => {
      // Let the empty-observation debounce and subsequent poll settle; otherwise
      // a stale positive observation can conceal a transparent-controls regression.
      await delay(2500);
      const state = await readState();
      assert.equal(state.playing?.hasVideo, true, 'Transparent controls hide a visibly playing video');
      assert.ok(state.playing.ids.some(id => id.includes('sidebar_poster')), 'Transparent controls drop the video identity');
      return state.playing;
    });
    await page.evaluate(() => {
      document.querySelector('#fixture-controls').remove();
      const modal = document.createElement('div'); modal.id = 'fixture-modal'; modal.setAttribute('role', 'dialog');
      modal.style.cssText = 'position:fixed;inset:0;background:white;z-index:2147483647'; modal.textContent = 'Synthetic blocking dialog'; document.body.append(modal);
      window.dispatchEvent(new Event('focus'));
    });
    await check('Now-playing: video covered by modal is not selected', async () => {
      const state = await waitState(value => value.playing?.hasVideo === false && value.playing.ids.length === 0);
      assert.equal(state.playing?.hasVideo, false, 'Covered video remains active');
      assert.deepEqual(state.playing.ids, []);
      return state.playing;
    });
    await page.screenshot({ path: path.join(output, `section-${run}.png`) });
    await page.evaluate(() => window.__fixtureStream?.getTracks().forEach(track => track.stop()));
    report.summary = { total: report.results.length, passed: report.results.filter(result => result.pass).length, failed: report.results.filter(result => !result.pass).length, browserErrors: report.errors.length };
    if (report.summary.failed || report.errors.length) process.exitCode = 1;
  } catch (error) {
    report.fatal = { message: error.message, stack: error.stack };
    process.exitCode = 1;
  } finally {
    report.workspaceHashesAtEnd = hashes(root);
    report.workspaceChangedDuringRun = sources.filter(file => report.workspaceHashesAtStart?.[file] !== report.workspaceHashesAtEnd[file]);
    report.finishedAt = new Date().toISOString();
    save();
    if (context) await context.close();
    console.log(JSON.stringify({ report: reportPath, summary: report.summary, fatal: report.fatal?.message }));
  }
}
main();
