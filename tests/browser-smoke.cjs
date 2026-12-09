// Isolated extension integration checks. No account or real media is used.
// FACESCRAP_PLAYWRIGHT may point to an existing Playwright installation.
// FACESCRAP_CHROME must point to Chrome for Testing (not a personal profile).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { chromium } = require(process.env.FACESCRAP_PLAYWRIGHT || 'playwright');

const root = path.resolve(__dirname, '..');
const source = path.resolve(process.env.FACESCRAP_SMOKE_SOURCE || root);
const run = (process.env.FACESCRAP_SMOKE_RUN || new Date().toISOString()).replace(/[^a-zA-Z0-9_-]/g, '_');
const output = path.join(__dirname, 'artifacts', `smoke-${run}`);
const results = [];
const errors = [];
const sourceFiles = ['manifest.json', 'content.js', 'content-recovery.js', 'page-hook.js', 'service-worker.js', 'sidepanel/sidepanel.js', 'sidepanel/sidepanel.css', 'sidepanel/sidepanel.html', 'PRIVACY.html'];
const sourceHashes = () => Object.fromEntries(sourceFiles.map(file => [file, fs.existsSync(path.join(source, file)) ? crypto.createHash('sha256').update(fs.readFileSync(path.join(source, file))).digest('hex') : null]));
const report = { run, source: path.relative(root, source), auditDate: '2026-10-01', startedAt: new Date().toISOString(), results, errors };
const record = (name, detail) => {
  results.push({ name, detail });
  console.log(`PASS ${name}: ${JSON.stringify(detail)}`);
};

async function main() {
  assert.ok(process.env.FACESCRAP_CHROME, 'Set FACESCRAP_CHROME to Chrome for Testing');
  assert.equal(fs.existsSync(output), false, 'Use a fresh FACESCRAP_SMOKE_RUN to retain previous evidence.');
  fs.mkdirSync(output, { recursive: true });
  report.sourceHashes = sourceHashes();
  const fixture = spawn(process.execPath, [path.join(__dirname, 'overlay-browser.cjs')], {
    cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let context;
  try {
    await Promise.race([
      once(fixture.stdout, 'data'),
      once(fixture, 'exit').then(([code]) => { throw new Error(`Fixture exited: ${code}`); }),
      once(fixture, 'error').then(([error]) => { throw error; }),
    ]);
    // https://playwright.dev/docs/chrome-extensions
    context = await chromium.launchPersistentContext('', {
      executablePath: process.env.FACESCRAP_CHROME,
      channel: 'chromium', headless: true,
      viewport: { width: 1280, height: 900 },
      args: [`--disable-extensions-except=${source}`, `--load-extension=${source}`],
    });
    context.on('page', page => {
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => {
        if (message.type() === 'error') errors.push(message.text());
      });
    });
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.protocol === 'chrome-extension:' || url.hostname === '127.0.0.1') {
        if (url.pathname === '/favicon.ico') return route.fulfill({ status: 204 });
        return route.continue();
      }
      if (url.href === 'https://www.facebook.com/facescrap-local-test') {
        return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><title>Local FaceScrap fixture</title></head><body><h1>Local fixture</h1><img width="1000" height="1000" src="https://scontent.xx.fbcdn.net/v/t39.30808-6/123456789_234567890_345678901_n.jpg?oe=7FFFFFFF&oh=LOCAL"></body></html>' });
      }
      if (url.hostname === 'scontent.xx.fbcdn.net') {
        return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><rect width="1000" height="1000" fill="teal"/></svg>' });
      }
      if (url.hostname === 'www.facebook.com' && url.pathname === '/favicon.ico') return route.fulfill({ status: 204 });
      return route.abort();
    });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 15000 });
    const extensionId = new URL(worker.url()).hostname;
    const platform = await worker.evaluate(async () => ({
      manifest: chrome.runtime.getManifest(),
      rulesets: await chrome.declarativeNetRequest.getEnabledRulesets(),
      platform: await chrome.runtime.getPlatformInfo(),
      browser: navigator.userAgent,
    }));
    assert.equal(platform.manifest.version, JSON.parse(fs.readFileSync(path.join(source, 'manifest.json'), 'utf8')).version);
    assert.ok(platform.manifest.permissions.includes('declarativeNetRequestWithHostAccess'));
    assert.deepEqual(platform.rulesets, []);
    const browserVersion = context.browser().version();
    const targetVersion = fs.readFileSync(path.join(root, '.cft-version'), 'utf8').trim();
    assert.equal(browserVersion, process.env.FACESCRAP_EXPECTED_CHROME || targetVersion);
    record('MV3 worker starts with DNR disabled before consent', { version: platform.manifest.version, browser: browserVersion, targetVersion, rulesets: platform.rulesets });

    const panel = await context.newPage();
    await panel.setViewportSize({ width: 400, height: 900 });
    await panel.goto(`chrome-extension://${extensionId}/sidepanel/sidepanel.html`);
    await panel.waitForFunction(() => document.documentElement.dataset.boot !== 'pending');
    assert.equal(await panel.locator('html').getAttribute('data-boot'), 'consent');
    await panel.locator('#consent-accept').click();
    await panel.waitForFunction(() => document.documentElement.dataset.boot === 'ready');
    assert.equal(await panel.locator('html').getAttribute('data-boot'), 'ready');
    const consent = await worker.evaluate(async () => ({ receipt: (await chrome.storage.local.get('privacyConsent')).privacyConsent, rules: await chrome.declarativeNetRequest.getEnabledRulesets(), scripts: (await chrome.scripting.getRegisteredContentScripts()).map(script => script.id).sort() }));
    assert.equal(consent.receipt.version, 1);
    assert.deepEqual(consent.rules, ['fbcdn_referer']);
    assert.deepEqual(consent.scripts, ['facescrap-content', 'facescrap-hook']);
    record('Consent accepted through panel enables capture', consent);
    assert.equal(await panel.locator('#fatal').isVisible(), false);
    await panel.locator('#settings-open').click();
    await panel.locator('[data-seg="theme"] [data-value="light"]').click();
    await panel.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    await panel.locator('#lang [data-lang="es"]').click();
    await panel.waitForFunction(() => document.documentElement.lang === 'es');
    await panel.reload();
    await panel.waitForFunction(() => document.documentElement.dataset.boot === 'ready');
    assert.equal(await panel.locator('html').getAttribute('lang'), 'es');
    assert.equal(await panel.locator('html').getAttribute('data-theme'), 'light');
    await panel.screenshot({ path: path.join(output, 'panel.png'), fullPage: true });
    await panel.locator('#settings-open').click();
    await panel.screenshot({ path: path.join(output, 'settings.png'), fullPage: true });
    record('Panel startup, settings and persistence', { boot: 'ready', language: 'es', theme: 'light' });

    const offscreen = await worker.evaluate(async () => {
      await chrome.offscreen.createDocument({ url: 'offscreen/offscreen.html', reasons: ['BLOBS'], justification: 'Local compatibility test; no media fetch.' });
      const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
      await chrome.offscreen.closeDocument();
      return contexts.map(item => ({ contextType: item.contextType, documentUrl: item.documentUrl }));
    });
    assert.equal(offscreen.length, 1);
    assert.ok(offscreen[0].documentUrl.endsWith('/offscreen/offscreen.html'));
    record('Offscreen document lifecycle', { contexts: offscreen.length });

    const facebookFixture = await context.newPage();
    await facebookFixture.goto('https://www.facebook.com/facescrap-local-test');
    await facebookFixture.waitForFunction(() => document.querySelector('img')?.complete);
    let captured = [];
    const deadline = Date.now() + 15000;
    do {
      captured = await worker.evaluate(async () => Object.entries(await chrome.storage.session.get(null))
        .filter(([key]) => /^media_\d+$/.test(key))
        .flatMap(([, value]) => Array.isArray(value) ? value : []));
      if (captured.some(item => item.url?.includes('oh=LOCAL'))) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    } while (Date.now() < deadline);
    assert.ok(captured.some(item => item.url?.includes('oh=LOCAL')), 'Content script must capture the synthetic image');
    assert.ok(await facebookFixture.locator('html').getAttribute('data-vp-init'));
    record('MAIN hook + content script + worker capture', { syntheticImages: captured.filter(item => item.url?.includes('oh=LOCAL')).length });

    for (const variant of ['', '?recovery']) {
      const page = await context.newPage();
      await page.goto(`http://127.0.0.1:8765/${variant}`);
      await page.waitForFunction(() => document.querySelector('#status')?.dataset.result, { timeout: 15000 });
      assert.equal(await page.locator('#status').getAttribute('data-result'), 'passed', await page.locator('#status').textContent());
      assert.equal(await page.locator('#checks li').count(), 13);
      await page.screenshot({ path: path.join(output, variant ? 'overlay-recovery.png' : 'overlay.png'), fullPage: true });
      record(`Overlay ${variant ? 'recovery' : 'standard'}`, { checks: 13 });
      await page.close();
    }
    assert.deepEqual(errors, [], 'Browser must not report JavaScript or console errors');
    record('Page JavaScript and console errors', { count: errors.length });
  } catch (error) {
    report.fatal = error.stack;
    throw error;
  } finally {
    report.finishedAt = new Date().toISOString();
    report.sourceHashesAtEnd = sourceHashes();
    report.sourceStable = JSON.stringify(report.sourceHashes) === JSON.stringify(report.sourceHashesAtEnd);
    fs.writeFileSync(path.join(output, 'browser-results.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(`Evidence: ${output}`);
    if (context) await context.close();
    fixture.kill();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
