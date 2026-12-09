// Local browser regression fixture, using the exact shipped overlay module.
// Run: node tests/overlay-browser.cjs, then open the printed URL in a browser.
// No Facebook requests or actual downloads are made.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  res.setHeader('Cache-Control', 'no-store');
  if (url.pathname === '/overlay.js') {
    const recovery = url.searchParams.has('recovery');
    const source = fs.readFileSync(path.join(root, recovery ? 'content-recovery.js' : 'content.js'), 'utf8');
    const from = source.indexOf('  // src/content/download-overlay.ts');
    const to = source.indexOf('  // src/content/visible-media.ts', from);
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.end(source.slice(from, to) + (recovery ? '\ninit_download_overlay();' : ''));
  } else if (url.pathname === '/') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(fs.readFileSync(path.join(__dirname, 'overlay-browser.html')));
  } else {
    res.writeHead(404); res.end();
  }
});
server.listen(8765, '127.0.0.1', () => console.log('Overlay fixture: http://127.0.0.1:8765/ (also /?recovery)'));
