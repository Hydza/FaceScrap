// Run with: node --test tests/offscreen-fetch.test.cjs
// Exercise the shipped fetcher with deterministic HTTP responses; no network.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const source = fs.readFileSync(path.join(__dirname, '..', 'offscreen/offscreen.js'), 'utf8');
const end = source.lastIndexOf('})();');
assert.notEqual(end, -1, 'The shipped bundle must retain its enclosing IIFE.');
const activeTimers = new Set();
function trackedTimeout(callback, delay) {
  const timer = setTimeout(() => { activeTimers.delete(timer); callback(); }, delay);
  activeTimers.add(timer);
  return timer;
}
function trackedClearTimeout(timer) {
  activeTimers.delete(timer);
  clearTimeout(timer);
}
const context = vm.createContext({
  chrome: { runtime: { onMessage: { addListener() {} }, onConnect: { addListener() {} } } },
  TextEncoder, Blob, URL, AbortController, DOMException,
  setTimeout: trackedTimeout, clearTimeout: trackedClearTimeout,
  performance, console
});
vm.runInContext(source.slice(0, end) + 'globalThis.fetchTrack = fetchTrackWithBudget;\n})();', context);
const encoder = new TextEncoder();
const url = 'https://fixture.fbcdn.net/track.mp4';

function response(text, { status = 200, range, length, encoding, interrupted = false, stream = true } = {}) {
  const bytes = encoder.encode(text);
  const headers = new Headers();
  if (range !== undefined) headers.set('Content-Range', range);
  if (length !== undefined) headers.set('Content-Length', String(length));
  if (encoding !== undefined) headers.set('Content-Encoding', encoding);
  let read = false;
  return {
    ok: status >= 200 && status < 300, status, headers,
    body: stream ? {
      getReader: () => ({
        async read() {
          if (!read) { read = true; return { done: false, value: bytes }; }
          if (interrupted) throw new Error('Simulated connection interruption');
          return { done: true };
        }
      })
    } : null,
    arrayBuffer: async () => bytes.buffer
  };
}

function download(responses, options = {}) {
  const requests = [];
  const progress = [];
  const shared = { used: 0, limit: 100 };
  const promise = context.fetchTrack(url, bytes => progress.push(bytes), {
    attempts: responses.length, retryDelayMs: 0, stallMs: 1000,
    fetch: async (_url, init) => {
      requests.push(init.headers?.Range ?? null);
      const next = responses[requests.length - 1];
      assert.ok(next, 'Unexpected extra HTTP attempt');
      return next;
    },
    ...options
  }, shared);
  return { promise, requests, progress, shared };
}

const interrupted = () => response('abc', { length: 6, interrupted: true });

for (const range of [undefined, 'not-a-range', 'bytes 3-', 'bytes 3-2/6', 'bytes 3-6/6', 'bytes 3-5/9007199254740992']) {
  test(`rejects resumed 206 with invalid Content-Range: ${range}`, async () => {
    const job = download([interrupted(), response('abcdef', { status: 206, range })]);
    await assert.rejects(job.promise, /range/i);
    assert.deepEqual(job.requests, [null, 'bytes=3-']);
  });
}

test('retries from zero after an unverified partial response', async () => {
  const job = download([
    interrupted(), response('abcdef', { status: 206 }), response('abcdef', { length: 6 })
  ]);
  assert.equal(await (await job.promise).text(), 'abcdef');
  assert.deepEqual(job.requests, [null, 'bytes=3-', null]);
  assert.equal(job.shared.used, 6);
});

test('a full 200 response resets the interrupted prefix', async () => {
  const job = download([interrupted(), response('abcdef', { length: 6 })]);
  assert.equal(await (await job.promise).text(), 'abcdef');
  assert.deepEqual(job.requests, [null, 'bytes=3-']);
  assert.equal(job.shared.used, 6);
  assert.ok(job.progress.includes(0));
});

test('a valid 206 resumes exactly at the retained byte offset', async () => {
  const job = download([interrupted(), response('def', { status: 206, range: 'bytes 3-5/6', length: 3 })]);
  assert.equal(await (await job.promise).text(), 'abcdef');
  assert.equal(job.shared.used, 6);
});

test('a valid 206 restart at zero replaces the interrupted prefix', async () => {
  const job = download([interrupted(), response('abcdef', { status: 206, range: 'bytes 0-5/6', length: 6 })]);
  assert.equal(await (await job.promise).text(), 'abcdef');
  assert.equal(job.shared.used, 6);
});

test('rejects a resumed 206 response at the wrong nonzero offset', async () => {
  const job = download([interrupted(), response('ef', { status: 206, range: 'bytes 4-5/6' })]);
  await assert.rejects(job.promise, /offset|range/i);
  assert.equal(job.shared.used, 0);
});

test('rejects a first 206 response that starts after byte zero', async () => {
  const job = download([response('def', { status: 206, range: 'bytes 3-5/6' })]);
  await assert.rejects(job.promise, /offset|range/i);
});

test('accepts a complete first 206 response starting at zero', async () => {
  const job = download([response('abcdef', { status: 206, range: 'bytes 0-5/6' })]);
  assert.equal(await (await job.promise).text(), 'abcdef');
});

test('accepts the RFC Content-Range syntax for an unknown total length', async () => {
  const job = download([interrupted(), response('def', { status: 206, range: 'bytes 3-5/*' })]);
  assert.equal(await (await job.promise).text(), 'abcdef');
});

test('preserves a previously declared total when the resumed range uses an asterisk', async () => {
  const job = download([
    response('abc', { length: 9, interrupted: true }),
    response('def', { status: 206, range: 'bytes 3-5/*' })
  ]);
  await assert.rejects(job.promise, /incomplete|length|bytes/i);
});

test('rejects a resumed total that contradicts the retained response', async () => {
  const job = download([
    response('abc', { length: 9, interrupted: true }),
    response('def', { status: 206, range: 'bytes 3-5/6' })
  ]);
  await assert.rejects(job.promise, /length|range|total/i);
  assert.equal(job.shared.used, 0);
});

test('does not infer a complete resource from a partial response with no known total', async () => {
  const job = download([response('abc', { status: 206, range: 'bytes 0-2/*' })]);
  await assert.rejects(job.promise, /length|range|total/i);
});

test('continues to the preserved total after a resumed range omits its total', async () => {
  const job = download([
    response('abc', { length: 9, interrupted: true }),
    response('def', { status: 206, range: 'bytes 3-5/*' }),
    response('ghi', { status: 206, range: 'bytes 6-8/9' })
  ]);
  assert.equal(await (await job.promise).text(), 'abcdefghi');
  assert.deepEqual(job.requests, [null, 'bytes=3-', 'bytes=6-']);
});

test('a full response restart may establish a different complete length', async () => {
  const job = download([
    response('abc', { length: 9, interrupted: true }), response('abcdef', { length: 6 })
  ]);
  assert.equal(await (await job.promise).text(), 'abcdef');
  assert.equal(job.shared.used, 6);
});

test('a full response clears old length metadata even when the prior attempt received no bytes', async () => {
  const job = download([
    response('', { length: 9, interrupted: true }), response('abcdef')
  ]);
  assert.equal(await (await job.promise).text(), 'abcdef');
  assert.deepEqual(job.requests, [null, null]);
});

test('fetches the remainder when a valid 206 covers only part of the resource', async () => {
  const job = download([
    response('abc', { status: 206, range: 'bytes 0-2/6' }),
    response('def', { status: 206, range: 'bytes 3-5/6' })
  ]);
  assert.equal(await (await job.promise).text(), 'abcdef');
  assert.deepEqual(job.requests, [null, 'bytes=3-']);
});

for (const stream of [true, false]) {
  test(`rejects a short 206 payload (stream=${stream})`, async () => {
    const job = download([response('abc', { status: 206, range: 'bytes 0-5/6', stream })]);
    await assert.rejects(job.promise, /length|incomplete|bytes/i);
  });

  test(`rejects an overlong 206 payload (stream=${stream})`, async () => {
    const job = download([response('abcdef', { status: 206, range: 'bytes 0-2/3', stream })]);
    await assert.rejects(job.promise, /length|bytes/i);
  });
}

test('rejects inconsistent range and Content-Length metadata', async () => {
  const job = download([response('abcdef', { status: 206, range: 'bytes 0-5/6', length: 3 })]);
  await assert.rejects(job.promise, /length/i);
});

test('does not accept a full response shorter than its Content-Length', async () => {
  const job = download([response('abc', { length: 6 })]);
  await assert.rejects(job.promise, /length|incomplete|bytes/i);
});

test('retains the received prefix when a declared payload ends early', async () => {
  const job = download([
    response('abc', { length: 6 }), response('def', { status: 206, range: 'bytes 3-5/6', length: 3 })
  ]);
  assert.equal(await (await job.promise).text(), 'abcdef');
  assert.deepEqual(job.requests, [null, 'bytes=3-']);
});

test('a decoded full response is not compared with its encoded Content-Length', async () => {
  const job = download([response('abcdef', { length: 20, encoding: 'gzip' })]);
  assert.equal(await (await job.promise).text(), 'abcdef');
});

test('retries a decoded interrupted response without using decoded Range offsets', async () => {
  const job = download([
    response('abc', { length: 20, encoding: 'gzip', interrupted: true }), response('abcdef', { length: 6 })
  ]);
  assert.equal(await (await job.promise).text(), 'abcdef');
  assert.deepEqual(job.requests, [null, null]);
  assert.equal(job.shared.used, 6);
});

test('rejects encoded partial content whose byte offsets cannot be safely combined', async () => {
  const job = download([response('abcdef', { status: 206, range: 'bytes 0-19/20', encoding: 'gzip' })]);
  await assert.rejects(job.promise, /range/i);
});

test('still enforces the track input byte budget', async () => {
  const job = download([response('abcdef', { length: 6 })], { maxBytes: 5 });
  await assert.rejects(job.promise, /safety limit/i);
});

test('track fetch rejects redirects without credentials and stops after three attempts', async () => {
  const requests = [];
  const shared = { used: 0, limit: 100 };
  const promise = context.fetchTrack(url, () => {}, {
    retryDelayMs: 0, stallMs: 1000,
    fetch: async (requestedUrl, init) => {
      requests.push({ requestedUrl, init });
      // Model Fetch: redirect:error rejects before following the Location URL.
      if (init.redirect === 'error') throw new TypeError('Redirect blocked');
      return response('external destination body');
    },
  }, shared);
  await assert.rejects(promise, error => error instanceof TypeError && error.message === 'Redirect blocked');
  assert.equal(requests.length, 3);
  for (const request of requests) {
    assert.equal(request.requestedUrl, url);
    assert.equal(request.init.redirect, 'error');
    assert.equal(request.init.credentials, 'omit');
  }
  assert.equal(shared.used, 0);
  assert.equal(activeTimers.size, 0, 'failed attempts leave no stall timer');
});

test('a redirect during resume fails without publishing or retaining the partial track', async () => {
  const requests = [];
  const progress = [];
  const shared = { used: 0, limit: 100 };
  const promise = context.fetchTrack(url, bytes => progress.push(bytes), {
    retryDelayMs: 0, stallMs: 1000,
    fetch: async (_requestedUrl, init) => {
      requests.push(init.headers?.Range ?? null);
      if (requests.length === 1) return interrupted();
      if (init.redirect === 'error') throw new TypeError('Redirect blocked');
      return response('external destination body');
    },
  }, shared);
  await assert.rejects(promise, /Redirect blocked/);
  assert.deepEqual(requests, [null, 'bytes=3-', 'bytes=3-']);
  assert.ok(progress.includes(3), 'the interrupted prefix was received');
  assert.equal(progress.at(-1), 0, 'failed tracks release their progress and byte budget');
  assert.equal(shared.used, 0);
  assert.equal(activeTimers.size, 0);
});
