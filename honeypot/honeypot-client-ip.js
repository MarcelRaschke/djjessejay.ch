'use strict';

const { BlockList, isIP } = require('node:net');

function canonicalIp(value) {
  if (typeof value !== 'string' || value.includes('%')) return null;
  const family = isIP(value);
  if (family === 4) return value;
  if (family !== 6) return null;
  const address = new URL(`http://[${value}]/`).hostname.slice(1, -1);
  const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(address);
  if (!mapped) return address;
  const high = parseInt(mapped[1], 16), low = parseInt(mapped[2], 16);
  return `${high >>> 8}.${high & 255}.${low >>> 8}.${low & 255}`;
}

// Explicitly trust only immediate proxies that overwrite CF-Connecting-IP and
// cannot be bypassed. Do not change global Express trust or trust arbitrary XFF.
function createClientIpResolver(trustedProxies = '') {
  if (typeof trustedProxies !== 'string') throw new Error('HONEYPOT_TRUSTED_PROXIES must be an IP/CIDR list');
  const entries = trustedProxies.trim() ? trustedProxies.split(',') : [];
  if (entries.length > 64) throw new Error('Too many trusted honeypot proxies');
  const trusted = new BlockList();
  for (const entry of entries) {
    const parts = entry.trim().split('/');
    const address = canonicalIp(parts[0]), family = isIP(parts[0]);
    const maximum = family === 4 ? 32 : 128;
    let prefix = parts.length === 1 ? maximum : Number(parts[1]);
    if (!address || parts.length > 2 || (parts.length === 2 && !/^\d+$/.test(parts[1])) ||
        !Number.isInteger(prefix) || prefix < 1 || prefix > maximum) {
      throw new Error('Invalid HONEYPOT_TRUSTED_PROXIES entry; blanket /0 trust is forbidden');
    }
    if (family === 6 && isIP(address) === 4) {
      if (prefix <= 96) throw new Error('Mapped proxy CIDRs must be narrower than /96');
      prefix -= 96;
    }
    trusted.addSubnet(address, prefix, isIP(address) === 4 ? 'ipv4' : 'ipv6');
  }
  return req => {
    const peer = canonicalIp(req.socket?.remoteAddress);
    if (!peer) return 'unknown';
    if (!trusted.check(peer, isIP(peer) === 4 ? 'ipv4' : 'ipv6')) return peer;
    let occurrences = 0;
    for (let i = 0; i < (req.rawHeaders?.length || 0); i += 2) {
      if (String(req.rawHeaders[i]).toLowerCase() === 'cf-connecting-ip') occurrences++;
    }
    if (occurrences > 1) return peer;
    return canonicalIp(req.headers?.['cf-connecting-ip'] ?? req.get?.('cf-connecting-ip')) || peer;
  };
}

module.exports = { createClientIpResolver };
