'use strict';

const crypto = require('crypto');
const express = require('express');
const { getRecentHits } = require('./honeypot-middleware');

// Token via `x-honeypot-token` header (preferred: query strings end up in access
// logs) or `?token=`. Disabled entirely when HONEYPOT_MONITOR_TOKEN is unset.
function isAuthorized(req) {
  const expected = process.env.HONEYPOT_MONITOR_TOKEN;
  const supplied = req.get('x-honeypot-token') || req.query.token;
  if (!expected || typeof supplied !== 'string') return false;

  const a = crypto.createHash('sha256').update(supplied).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function parseMinutes(value, fallback, maximum) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const minutes = Number(value);
  return Number.isFinite(minutes) && minutes > 0 ? Math.min(minutes, maximum) : null;
}

function csvCell(value) {
  let text = ['string', 'number', 'boolean'].includes(typeof value) ? String(value) : '';
  if (/^[\s\x00-\x1f\x7f]*[=+\-@]/u.test(text) || /^[\t\r\n]/u.test(text)) text = "'" + text;
  return `"${text.replace(/"/g, '""')}"`;
}

async function readHits(minutes, res) {
  try { return await getRecentHits(minutes); } catch (err) {
    if (err.status !== 503) {
      console.error('[HONEYPOT] Monitor read failed');
      res.status(500).json({ error: 'Honeypot monitor unavailable' });
      return null;
    }
    res.set('Retry-After', '1');
    res.status(503).json({ error: 'Honeypot monitor is busy' });
    return null;
  }
}

// Create honeypot monitoring router
function createHoneypotMonitor() {
  const router = express.Router();

  // List recent honeypot hits (requires auth token)
  router.get('/honeypot/hits', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!isAuthorized(req)) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const minutes = parseMinutes(req.query.minutes, 60, 1440); // Max 24h
    if (minutes === null) return res.status(400).json({ error: 'minutes must be a positive finite number' });
    const result = await readHits(minutes, res);
    if (!result) return;
    const { hits, truncated } = result;

    // Aggregate statistics
    const stats = {
      totalHits: hits.length,
      timeWindow: `${minutes}m`,
      uniqueIPs: new Set(hits.map(h => h.ip)).size,
      uniquePaths: new Set(hits.map(h => h.path)).size,
      methods: Object.create(null),
      topIPs: Object.create(null),
      topPaths: Object.create(null)
    };

    // Count by method
    hits.forEach(hit => {
      stats.methods[hit.method] = (stats.methods[hit.method] || 0) + 1;
      stats.topIPs[hit.ip] = (stats.topIPs[hit.ip] || 0) + 1;
      stats.topPaths[hit.path] = (stats.topPaths[hit.path] || 0) + 1;
    });

    // Top 5 IPs and paths
    stats.topIPs = Object.entries(stats.topIPs)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 5)
      .map(([ip, count]) => ({ ip, count }));

    stats.topPaths = Object.entries(stats.topPaths)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 5)
      .map(([path, count]) => ({ path, count }));

    res.json({
      stats,
      truncated,
      recentHits: hits.slice(-50) // Last 50 hits
    });
  });

  // Export honeypot logs as CSV
  router.get('/honeypot/export', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!isAuthorized(req)) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const minutes = parseMinutes(req.query.minutes, 1440, 2880); // Max 48h
    if (minutes === null) return res.status(400).json({ error: 'minutes must be a positive finite number' });
    const result = await readHits(minutes, res);
    if (!result) return;
    const { hits, truncated } = result;

    // Convert to CSV
    const headers = ['timestamp', 'ip', 'userAgent', 'path', 'method', 'payloadSize', 'referer'];
    const rows = hits.map(hit => [
      hit.timestamp,
      hit.ip,
      hit.userAgent,
      hit.path,
      hit.method,
      hit.payloadSize,
      hit.headers?.referer || ''
    ]);

    const csv = [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');

    res.set({
      'Content-Type': 'text/csv',
      'X-Honeypot-Truncated': String(Boolean(truncated)),
      'Content-Disposition': `attachment; filename=honeypot-${Date.now()}.csv`
    });
    res.send(csv);
  });

  return router;
}

module.exports = {
  createHoneypotMonitor
};
