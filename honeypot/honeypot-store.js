'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { setImmediate: yieldToRequests } = require('node:timers/promises');

const DEFAULT_LIMITS = Object.freeze({
  maxRecordBytes: 4096, maxQueueEntries: 128, maxFileBytes: 10 * 1024 * 1024,
  maxReadBytes: 1024 * 1024, maxReadEntries: 5000, maxConcurrentReads: 2
});

// One process owns each log path. No external copytruncate/rotation on this file.
function createLogStore(logFile, { limits: overrides = {}, onError = () => {} } = {}) {
  const limits = { ...DEFAULT_LIMITS, ...overrides };
  if (Object.values(limits).some(n => !Number.isSafeInteger(n) || n < 1) ||
      limits.maxRecordBytes > limits.maxFileBytes) throw new Error('Invalid honeypot storage limits');
  const queue = [];
  let draining = null, initialized = false, size = 0, activeReads = 0;

  async function fileSize(file) {
    try { return (await fs.stat(file)).size; } catch (err) {
      if (err.code === 'ENOENT') return 0;
      throw err;
    }
  }

  async function drain() {
    try {
      if (!initialized) {
        await fs.mkdir(path.dirname(logFile), { recursive: true, mode: 0o700 });
        size = await fileSize(logFile);
        // Do not silently erase pre-existing evidence. The runbook requires an
        // offline backup/move before adopting the bounded retention policy.
        if (size > limits.maxFileBytes || await fileSize(`${logFile}.1`) > limits.maxFileBytes) {
          throw new Error('Oversized legacy honeypot log: back up and move it before enabling writes');
        }
        initialized = true;
      }
      while (queue.length) {
        const line = queue[0], bytes = Buffer.byteLength(line);
        if (size + bytes > limits.maxFileBytes) {
          await fs.rename(logFile, `${logFile}.1`).catch(err => {
            if (err.code !== 'ENOENT') throw err;
          });
          size = 0;
        }
        await fs.appendFile(logFile, line, { mode: 0o600 });
        size += bytes;
        queue.shift();
      }
    } catch (err) {
      queue.length = 0;
      initialized = false;
      onError(err);
    }
  }

  function startDrain() {
    if (!draining && queue.length) {
      draining = drain().finally(() => {
        draining = null;
        startDrain();
      });
    }
  }

  function append(entry) {
    const line = JSON.stringify(entry) + '\n';
    if (Buffer.byteLength(line) > limits.maxRecordBytes || queue.length >= limits.maxQueueEntries) {
      onError(new Error('Honeypot log record/queue limit reached; telemetry dropped'));
      return false;
    }
    queue.push(line);
    startDrain();
    return true;
  }

  async function readTail(file, budget) {
    let handle;
    try {
      handle = await fs.open(file, 'r');
      const stat = await handle.stat();
      const start = Math.max(0, stat.size - budget);
      const buffer = Buffer.alloc(Math.min(stat.size, budget));
      let offset = 0;
      while (offset < buffer.length) {
        const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, start + offset);
        if (!bytesRead) break;
        offset += bytesRead;
      }
      let data = buffer.subarray(0, offset);
      if (start > 0) {
        const newline = data.indexOf(10);
        data = newline < 0 ? Buffer.alloc(0) : data.subarray(newline + 1);
      }
      return { data, bytes: offset, truncated: start > 0, identity: `${stat.dev}:${stat.ino}` };
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    } finally {
      if (handle) await handle.close();
    }
  }

  async function getRecentHits(minutes = 60, ipFilter = null) {
    if (activeReads >= limits.maxConcurrentReads) {
      const error = new Error('Honeypot monitor is busy');
      error.status = 503;
      throw error;
    }
    activeReads++;
    try {
      const cutoff = Date.now() - minutes * 60 * 1000;
      const hits = [], identities = new Set();
      let budget = limits.maxReadBytes, inspected = 0, truncated = false;
      for (const file of [logFile, `${logFile}.1`]) {
        if (!budget) { truncated = true; break; }
        const tail = await readTail(file, budget);
        if (!tail) continue;
        budget -= tail.bytes;
        truncated ||= tail.truncated;
        // Avoid duplicate entries if rotation moves the open current file to .1.
        if (identities.has(tail.identity)) { truncated = true; continue; }
        identities.add(tail.identity);
        const lines = tail.data.toString('utf8').split('\n');
        for (let i = lines.length - 1; i >= 0; i--) {
          if (i % 128 === 0) await yieldToRequests();
          if (!lines[i]) continue;
          // The entry budget counts attempted records, not only matching hits.
          // Old timestamps, malformed records and IP filters cannot evade it.
          if (inspected >= limits.maxReadEntries) { truncated = true; break; }
          inspected++;
          if (Buffer.byteLength(lines[i]) > limits.maxRecordBytes) continue;
          let entry;
          try { entry = JSON.parse(lines[i]); } catch { continue; }
          if (!entry || typeof entry !== 'object' || Array.isArray(entry) ||
              typeof entry.ip !== 'string' || typeof entry.path !== 'string' ||
              typeof entry.method !== 'string' || typeof entry.timestamp !== 'string' ||
              !(Date.parse(entry.timestamp) > cutoff) ||
              (ipFilter && entry.ip !== ipFilter)) continue;
          hits.push(entry);
        }
        if (inspected >= limits.maxReadEntries) { truncated = true; break; }
      }
      return { hits: hits.reverse(), truncated };
    } finally { activeReads--; }
  }

  return { append, getRecentHits, flush: async () => { while (draining) await draining; } };
}

module.exports = { createLogStore, DEFAULT_LIMITS };
