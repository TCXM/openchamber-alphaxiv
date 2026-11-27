import assert from 'node:assert/strict';
import test from 'node:test';
import { createPaperCache } from '../src/paper-cache.js';

test('reuses concurrent and completed reads, then reloads after expiry or failure', async () => {
  let now = 0;
  let loads = 0;
  const cache = createPaperCache({ maxEntries: 4, maxBytes: 200, now: () => now });
  const load = () => ++loads;
  const a = cache.get('paper', 100, load);
  assert.equal(cache.get('paper', 100, load), a);
  assert.equal(await a, 1);
  assert.equal(await cache.get('paper', 100, load), 1);
  now = 100;
  await assert.rejects(cache.get('paper', 100, () => Promise.reject(new Error('offline'))));
  assert.equal(await cache.get('paper', 100, load), 2);
});

test('bounds retained entries and bytes and does not restore a pending read after clearing', async () => {
  const cache = createPaperCache({ maxEntries: 2, maxBytes: 22 });
  const put = (key, value) => cache.get(key, 1000, () => value);
  await put('a', 'aaa');
  await put('b', 'bbb');
  await put('a', 'unused');
  await put('c', 'ccc');
  assert.equal(await put('b', 'new'), 'new');
  await put('oversize', '0123456789123456789');
  assert.equal(await put('oversize', 'fresh'), 'fresh');
  let resolve;
  const pending = cache.get('pending', 1000, () => new Promise(done => { resolve = done; }));
  await Promise.resolve();
  cache.clear();
  assert.equal(await put('pending', 'new'), 'new');
  resolve('old');
  assert.equal(await pending, 'old');
  assert.equal(await put('pending', 'unused'), 'new');
});
