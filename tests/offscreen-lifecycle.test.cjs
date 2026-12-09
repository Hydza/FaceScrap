// Verify each failed request is stopped before retrying or leaving the fetcher.
// No network: abort-aware responses model headers arriving before the body.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const source = fs.readFileSync(path.join(__dirname, '..', 'offscreen/offscreen.js'), 'utf8');
const end = source.lastIndexOf('})();');
assert.notEqual(end, -1);
const context = vm.createContext({
  chrome: { runtime: { onMessage: { addListener() {} }, onConnect: { addListener() {} } } },
  Blob, URL, AbortController, DOMException, TextEncoder,
  setTimeout, clearTimeout, console, performance
});
vm.runInContext(source.slice(0, end) + 'globalThis.fetchTrack = fetchTrackWithBudget;\n})();', context);
const url = 'https://fixture.fbcdn.net/track.mp4';
const options = { attempts: 2, retryDelayMs: 0, stallMs: 1000 };

test('an HTTP rejection aborts the still-active response body', async () => {
  let requestSignal;
  let active = 0;
  const shared = { used: 0, limit: 100 };
  await assert.rejects(context.fetchTrack(url, () => {}, {
    ...options,
    fetch: async (_url, { signal }) => {
      requestSignal = signal;
      active++;
      signal.addEventListener('abort', () => active--, { once: true });
      return { ok: false, status: 403 };
    }
  }, shared), /403/);
  assert.equal(requestSignal.aborted, true, 'headers alone do not finish the response body');
  assert.equal(active, 0, 'a rejected track must not retain an active request');
  assert.equal(shared.used, 0);
});

test('transient HTTP failures retry without keeping their body alive', async () => {
  let previous;
  const result = await context.fetchTrack(url, () => {}, {
    ...options,
    fetch: async (_url, { signal }) => {
      if (previous) {
        assert.equal(previous.aborted, true);
        return new Response('complete');
      }
      previous = signal;
      return new Response('busy', { status: 429 });
    }
  }, { used: 0, limit: 100 });
  assert.equal(await result.text(), 'complete');
});

test('an unsatisfied range at the exact end confirms a chunked track', async () => {
  const result = await context.fetchTrack(url, () => {}, {
    ...options,
    fetch: async (_url, { headers }) => {
      if (headers?.Range === 'bytes=3-') return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */3' } });
      let first = true;
      return new Response(new ReadableStream({ pull(controller) {
        if (!first) throw new Error('EOF disconnected');
        first = false;
        controller.enqueue(new Uint8Array([97, 98, 99]));
      } }, { highWaterMark: 0 }));
    }
  }, { used: 0, limit: 100 });
  assert.equal(await result.text(), 'abc');
});

test('a failed body is stopped before its remaining bytes are requested', async () => {
  let active = 0;
  const activeBeforeRequest = [];
  const signals = [];
  const ranges = [];
  const shared = { used: 0, limit: 100 };
  const result = await context.fetchTrack(url, () => {}, {
    ...options,
    fetch: async (_url, { signal, headers }) => {
      activeBeforeRequest.push(active);
      signals.push(signal);
      ranges.push(headers?.Range ?? null);
      active++;
      signal.addEventListener('abort', () => active--, { once: true });
      const first = signals.length === 1;
      let reads = 0;
      return {
        ok: true, status: first ? 200 : 206,
        headers: new Headers(first
          ? { 'Content-Length': '6' }
          : { 'Content-Length': '3', 'Content-Range': 'bytes 3-5/6' }),
        body: { getReader: () => ({ read: async () => {
          if (reads++ === 0) return { done: false, value: new TextEncoder().encode(first ? 'abc' : 'def') };
          if (first) throw new Error('The response body failed');
          active--;
          return { done: true };
        } }) }
      };
    }
  }, shared);
  assert.equal(await result.text(), 'abcdef');
  assert.deepEqual(ranges, [null, 'bytes=3-']);
  assert.deepEqual(activeBeforeRequest, [0, 0], 'retries must not overlap abandoned responses');
  assert.equal(signals[0].aborted, true);
  assert.equal(signals[1].aborted, false, 'a successful request ends normally');
  assert.equal(active, 0);
  assert.equal(shared.used, 6);
});
