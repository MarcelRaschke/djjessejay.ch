import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createLogStore } = require('../honeypot/honeypot-store');
const entry = n => ({ timestamp: new Date().toISOString(), ip: '198.51.100.2',
  path: `/api/users/${n}`, method: 'GET', userAgent: 'test', sequence: n });
async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'honeypot-store-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return { dir, file: path.join(dir, 'hits.jsonl') };
}

test('burst bounds queue and oversized records without unbounded pending writes', async t => {
  const { file } = await fixture(t), errors = [];
  const store = createLogStore(file, { limits: { maxQueueEntries: 2, maxRecordBytes: 512 }, onError: e => errors.push(e.message) });
  const accepted = Array.from({ length: 200 }, (_, i) => store.append(entry(i))).filter(Boolean).length;
  assert.equal(accepted, 2);
  assert.equal(store.append({ ...entry(201), userAgent: 'x'.repeat(10000) }), false);
  await store.flush();
  assert.equal((await fs.readFile(file, 'utf8')).trim().split('\n').length, 2);
  assert.ok(errors.length > 0);
});

test('serialized rotation keeps only two capped files with newest entries', async t => {
  const { file, dir } = await fixture(t);
  const store = createLogStore(file, { limits: { maxFileBytes: 1024, maxRecordBytes: 512 } });
  for (let i = 0; i < 30; i++) { assert.ok(store.append(entry(i))); await store.flush(); }
  assert.deepEqual((await fs.readdir(dir)).sort(), ['hits.jsonl', 'hits.jsonl.1']);
  for (const name of [file, file + '.1']) assert.ok((await fs.stat(name)).size <= 1024);
  const result = await store.getRecentHits();
  assert.equal(result.hits.at(-1).sequence, 29);
  assert.equal(new Set(result.hits.map(e => e.sequence)).size, result.hits.length);
  assert.ok(result.hits.length < 30);
  assert.equal(result.truncated, false);
});

test('oversized legacy logs are preserved, do not grow, and remain bounded on reads', async t => {
  const { file } = await fixture(t), errors = [];
  const data = Array.from({ length: 100 }, (_, i) => JSON.stringify(entry(i))).join('\n') + '\n';
  await fs.writeFile(file, data);
  const store = createLogStore(file, { limits: { maxFileBytes: 1024, maxRecordBytes: 512, maxReadBytes: 700 }, onError: e => errors.push(e.message) });
  store.append(entry(101)); await store.flush();
  assert.equal(await fs.readFile(file, 'utf8'), data);
  assert.match(errors[0], /back up and move/);
  const result = await store.getRecentHits();
  assert.equal(result.truncated, true);
  assert.ok(result.hits.length > 0 && result.hits.length < 10);
  assert.equal(result.hits.at(-1).sequence, 99);
});

test('limits rows and concurrent reads; recovers reader slots and skips malformed data', async t => {
  const { file } = await fixture(t);
  const data = ['null', '{broken', JSON.stringify({ timestamp: new Date().toISOString() }),
    JSON.stringify({ ...entry(-1), timestamp: '2000-01-01T00:00:00Z' }),
    ...Array.from({ length: 20 }, (_, i) => JSON.stringify(entry(i)))].join('\n') + '\n';
  await fs.writeFile(file, data);
  const store = createLogStore(file, { limits: { maxReadEntries: 5 } });
  const first = store.getRecentHits(), second = store.getRecentHits();
  await assert.rejects(store.getRecentHits(), { status: 503 });
  const [result] = await Promise.all([first, second]);
  assert.equal(result.truncated, true);
  assert.deepEqual(result.hits.map(e => e.sequence), [15, 16, 17, 18, 19]);
  assert.equal((await store.getRecentHits()).hits.length, 5);
});

test('storage failures drop bounded telemetry and recover after the path is repaired', async t => {
  const { dir } = await fixture(t), errors = [];
  const parent = path.join(dir, 'parent'); await fs.writeFile(parent, 'not a directory');
  const store = createLogStore(path.join(parent, 'hits.jsonl'), { onError: e => errors.push(e.message) });
  store.append(entry(1)); await store.flush();
  assert.equal(errors.length, 1);
  await fs.unlink(parent); await fs.mkdir(parent);
  store.append(entry(2)); await store.flush();
  assert.deepEqual((await store.getRecentHits()).hits.map(e => e.sequence), [2]);
});

test('missing files and IP filtering return bounded empty/filtered results', async t => {
  const { file } = await fixture(t), store = createLogStore(file);
  assert.deepEqual(await store.getRecentHits(), { hits: [], truncated: false });
  store.append(entry(1)); await store.flush();
  assert.deepEqual((await store.getRecentHits(60, '192.0.2.1')).hits, []);
});

test('entry cap counts malformed, expired and IP-filtered rows before returning older matches', async t => {
  const { file } = await fixture(t);
  const expired = { ...entry(2), timestamp: '2000-01-01T00:00:00Z' };
  const filtered = { ...entry(3), ip: '203.0.113.9' };
  await fs.writeFile(file, [JSON.stringify(entry(1)), JSON.stringify(expired),
    JSON.stringify(filtered), '{broken'].join('\n') + '\n');
  const store = createLogStore(file, { limits: { maxReadEntries: 3 } });
  const result = await store.getRecentHits(60, '198.51.100.2');
  assert.equal(result.truncated, true);
  assert.deepEqual(result.hits, []);
});
