const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const source = fs.readFileSync(path.join(__dirname, '..', 'service-worker.js'), 'utf8');
const saved = () => ({ id: 'v:one', kind: 'video', source: 'video' });

function worker(storage, receipts, blobs = []) {
  const context = vm.createContext({ AbortController, crypto: { randomUUID }, console });
  const lock = source.slice(source.indexOf('  function createChainLock()'), source.indexOf('  function keyedSerialQueue()'));
  const start = source.indexOf('  function createDownloadJobs(');
  assert.ok(start >= 0, 'download jobs must have a persistent journal');
  const journal = source.slice(start, source.indexOf('  // src/background/content-script-recovery.ts', start));
  vm.runInContext(lock + journal, context);
  return context.createDownloadJobs({
    read: async key => structuredClone(storage[key]),
    write: async values => Object.assign(storage, structuredClone(values)),
    search: async () => [],
    persistReceipt: async (tabId, receipt) => receipts.push({ tabId, receipt }),
    releaseBlob: (url) => blobs.push(url),
  });
}

test('a download registers immediately and a restarted worker can settle its Saved receipt', async () => {
  const storage = {}, receipts = [], acknowledgements = [];
  const first = worker(storage, receipts);
  const job = await first.start(8, 8, saved(), undefined, response => acknowledgements.push(response));
  assert.equal(acknowledgements[0].jobId, job.id);
  await job.register(123);
  assert.equal(receipts.length, 0);

  const restarted = worker(storage, receipts);
  await restarted.onTerminal(123, 'complete');
  await restarted.onTerminal(123, 'complete');
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].tabId, 8);
  assert.equal(receipts[0].receipt.id, 'v:one');
  assert.equal((await restarted.status(job.id, 8)).ok, true);
  assert.equal((await restarted.status(job.id, 88)).ok, false);
});

test('tab removal aborts a pre-download job and duplicate request IDs do not start new work', async () => {
  const jobs = worker({}, []);
  const requestId = randomUUID();
  const first = await jobs.start(7, null, saved(), requestId, () => {});
  const duplicate = await jobs.start(7, null, saved(), requestId, () => {});
  assert.equal(duplicate, undefined);
  jobs.cancelTab(7);
  assert.equal(first.signal.aborted, true);
});

test('a recovered shared DASH transfer writes one receipt and releases its blob', async () => {
  const storage = {}, receipts = [], blobs = [];
  const first = worker(storage, receipts);
  const owner = await first.start(8, null, saved(), undefined, () => {});
  const follower = await first.start(8, null, saved(), undefined, () => {});
  await owner.register(123, { blobUrl: 'blob:fixture' });
  await follower.register(123, { deduped: true });

  const restarted = worker(storage, receipts, blobs);
  await restarted.onTerminal(123, 'complete');
  assert.equal(receipts.length, 1);
  assert.deepEqual(blobs, ['blob:fixture']);
  assert.equal((await restarted.status(follower.id, null)).deduped, true);
});
