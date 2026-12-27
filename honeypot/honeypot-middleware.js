'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('./honeypot-config');
const { createLogStore, DEFAULT_LIMITS } = require('./honeypot-store');
const { createAlertSender } = require('./honeypot-alerts');
const { createClientIpResolver } = require('./honeypot-client-ip');

const WINDOW_MS = 60 * 1000;
const MAX_TRACKED_IPS = 10000;
const MAX_LOGGED_FIELD = 512;
const ERROR_LOG_INTERVAL_MS = 60 * 1000;

const decoyPrefixes = config.fakeEndpoints.map(endpoint => endpoint.toLowerCase());

// Track per-IP probing to decide when to alert
const ipTracking = new Map();

let lastLogErrorAt = -Infinity;

// The honeypot must never take the site down: report storage problems, at most
// once a minute, and keep serving.
function reportLogError(err) {
  const now = Date.now();
  if (now - lastLogErrorAt < ERROR_LOG_INTERVAL_MS) return;
  lastLogErrorAt = now;
  console.error('[HONEYPOT] log write failed:', err.message);
}

const store = createLogStore(config.logFile, { onError: reportLogError });
const sendAlert = createAlertSender(config);
const resolveClientIp = createClientIpResolver(config.trustedProxies);

// Earlier versions logged to a path which was served by the old static handler.
const legacyLog = path.join(__dirname, 'logs', 'honeypot.jsonl');
if (fs.existsSync(legacyLog)) {
  console.warn(`[HONEYPOT] legacy log ${legacyLog} uses the obsolete log location; securely archive it before migration (the default is now honeypot/.logs/).`);
}

function clip(value, max = MAX_LOGGED_FIELD) {
  if (value === null || value === undefined) return null;
  return String(value).slice(0, max);
}

function safeQuery(query) {
  if (!query || typeof query !== 'object') return null;
  const result = Object.create(null);
  // Any parameter can carry a secret, including innocuous names or nested values.
  // Retain only bounded names, never the submitted values.
  for (const key of Object.keys(query).slice(0, 8)) {
    result[clip(key, 64)] = '[REDACTED]';
  }
  return Object.keys(result).length ? result : null;
}

// Queue a sanitized record with a byte budget, serialized writes and rotation.
function logHit(data) {
  const logEntry = {
    timestamp: new Date().toISOString(),
    ip: clip(data.ip, 64),
    // Untrusted client-supplied header values (Cloudflare or a spoofing client)
    forwardedFor: clip(data.forwardedFor),
    userAgent: clip(data.userAgent),
    path: clip(data.path),
    method: clip(data.method, 16),
    query: safeQuery(data.query),
    payloadSize: Number.isFinite(data.payloadSize) && data.payloadSize > 0 ? data.payloadSize : 0,
    headers: {
      referer: clip(typeof data.referer === 'string' ? data.referer.split(/[?#]/, 1)[0] : null),
      accept: clip(data.accept),
      'accept-language': clip(data.acceptLanguage)
    }
  };

  // JSON escaping may expand a character sixfold. Reduce fields as a unit so
  // even hostile control characters cannot exceed the record budget.
  if (Buffer.byteLength(JSON.stringify(logEntry) + '\n') > DEFAULT_LIMITS.maxRecordBytes) {
    logEntry.query = null;
    logEntry.truncated = true;
    for (const field of ['forwardedFor', 'userAgent', 'path']) logEntry[field] = clip(logEntry[field], 64);
    for (const field of Object.keys(logEntry.headers)) logEntry.headers[field] = clip(logEntry.headers[field], 64);
  }
  if (!store.append(logEntry)) return null;

  return logEntry;
}

function pruneTracking(now) {
  for (const [key, data] of ipTracking) {
    if (now - data.hitTime > WINDOW_MS && now - data.lastAlertAt > config.alerts.cooldownMs) {
      ipTracking.delete(key);
    }
  }
  if (ipTracking.size >= MAX_TRACKED_IPS) ipTracking.clear();
}

// Decide whether this hit should raise an alert. At most one alert per IP per
// cooldown period.
function shouldAlert(ip, requestPath, payloadSize) {
  const threshold = config.alerts.alertThresholds;
  const now = Date.now();

  if (ipTracking.size >= MAX_TRACKED_IPS) pruneTracking(now);

  let ipData = ipTracking.get(ip);
  if (!ipData) {
    ipData = { paths: new Set(), hitTime: now, lastAlertAt: 0 };
    ipTracking.set(ip, ipData);
  }

  if (now - ipData.hitTime > WINDOW_MS) {
    ipData.paths.clear();
    ipData.hitTime = now;
  }
  // Fixed-size fingerprint: keeps "distinct full path" semantics without retaining attacker-sized strings
  if (ipData.paths.size < threshold.uniquePathsPerIP) {
    ipData.paths.add(crypto.createHash('sha256').update(requestPath).digest('base64'));
  }

  if (now - ipData.lastAlertAt < config.alerts.cooldownMs) return null;

  let alert = null;
  if (payloadSize > threshold.payloadSize) {
    alert = { type: 'oversized_payload', message: `Payload ${payloadSize} bytes exceeds ${threshold.payloadSize}` };
  } else if (ipData.paths.size >= threshold.uniquePathsPerIP) {
    alert = {
      type: 'scanning_behavior',
      message: `IP ${ip} requested ${ipData.paths.size} distinct decoy paths in 1 minute`
    };
  }

  if (alert) ipData.lastAlertAt = now;
  return alert;
}

// Honeypot middleware factory
function createHoneypotMiddleware({ now = Date.now } = {}) {
  let windowStart = now(), totalHits = 0;
  const perIP = new Map();
  function admit(ip) {
    const time = now();
    if (time - windowStart >= WINDOW_MS) {
      windowStart = time;
      totalHits = 0;
      perIP.clear();
    }
    const count = perIP.get(ip) || 0;
    if (totalHits >= config.limits.hitsPerMinute || count >= config.limits.hitsPerIPPerMinute) return false;
    totalHits++;
    perIP.set(ip, count + 1);
    return true;
  }
  return (req, res, next) => {
    const requestPath = req.path;
    const lowerPath = requestPath.toLowerCase();

    if (!decoyPrefixes.some(prefix => lowerPath.startsWith(prefix))) {
      return next(); // Not a honeypot path, continue normally
    }

    try {
      const ip = resolveClientIp(req);
      // Decoys stop here before query parsing, I/O, tracking and alert delivery.
      if (!admit(ip)) {
        res.set('Retry-After', String(Math.max(1, Math.ceil((WINDOW_MS - (now() - windowStart)) / 1000))));
        return res.status(429).json({ error: 'Too many requests' });
      }

      // Payload size from Content-Length (never consume the request stream)
      const payloadSize = Number(req.get('content-length')) || 0;

      const logEntry = logHit({
        ip,
        forwardedFor: req.get('cf-connecting-ip') || req.get('x-forwarded-for'),
        userAgent: req.get('user-agent') || 'unknown',
        path: requestPath,
        method: req.method,
        query: Object.keys(req.query).length > 0 ? req.query : null,
        payloadSize,
        referer: req.get('referer'),
        accept: req.get('accept'),
        acceptLanguage: req.get('accept-language')
      });

      const alert = logEntry && shouldAlert(ip, requestPath, payloadSize);
      if (alert) {
        sendAlert(alert, logEntry).catch(() => console.error('[HONEYPOT] Alert delivery failed'));
      }
    } catch (err) {
      reportLogError(err);
    }

    // Determine response based on endpoint type
    let response = config.responses.default;
    if (lowerPath.includes('wp-') || lowerPath.includes('admin')) {
      response = config.responses.admin;
    } else if (lowerPath.includes('api')) {
      response = config.responses.api;
    }

    res.status(response.status).json(response.body);
  };
}

module.exports = {
  createHoneypotMiddleware,
  getRecentHits: store.getRecentHits,
  logHit,
  flushLogs: store.flush
};
