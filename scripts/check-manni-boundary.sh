#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

fail() {
  printf 'MANNI-BOUNDARY gate failed: %s\n' "$*" >&2
  exit 1
}

[[ -f js/manni.js ]] || fail 'missing js/manni.js'
[[ -f tests/manni-boundary.test.js ]] || fail 'missing tests/manni-boundary.test.js'
command -v node >/dev/null 2>&1 || fail 'node is required'

# I3: inspect executable source after removing comments and string literals.
# MANNI legitimately holds audio authority, so audio symbols are allowed here;
# the denied surface is lighting. Generic names such as `channel` remain
# allowed because audio channels are in scope -- lighting is denied by
# transport and operation name instead. Dynamic code construction is denied
# outright: string literals are stripped before this scan, so a built-at-
# runtime identifier would otherwise walk straight past it.
node --input-type=module <<'NODE'
import fs from 'node:fs';

const source = fs.readFileSync('js/manni.js', 'utf8');
const executable = source
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\/\/.*$/gm, '')
  .replace(/'(?:\\.|[^'\\])*'/g, '')
  .replace(/"(?:\\.|[^"\\])*"/g, '')
  .replace(/`(?:\\.|[^`\\])*`/g, '');

const forbidden = [
  // Lighting authority, direct.
  /dmx/i,
  /universe/i,
  /fixture/i,
  /dimmer/i,
  /strobe/i,
  /blackout/i,
  // Lighting authority over IP. Network is in scope for MANNI, so the
  // transports that carry DMX over it are denied by name and by port.
  /artnet/i,
  /sacn/i,
  /\be1\.?31/i,
  /\b6454\b/,
  /\b5568\b/,
  // Lighting authority over serial.
  /enttec/i,
  /\bnavigator\.serial\b/,
  /\b(?:serialPort|requestPort)\b/i,
  // Dynamic code construction defeats this scan.
  /\beval\s*\(/,
  /\bnew\s+Function\b/,
  /\bFunction\s*\(/,
  /\bimport\s*\(/,
  /\bimportScripts\b/
];

for (const pattern of forbidden) {
  if (pattern.test(executable)) {
    throw new Error(`forbidden MANNI lighting or dynamic-code symbol: ${pattern}`);
  }
}

// Second tier: the contents of string and template literals, which the scan
// above deliberately removed. A comment may document this boundary, but no
// string in this module may carry a lighting endpoint -- otherwise a literal
// such as 'udp://10.0.0.5:6454' would pass tier one untouched.
const literals = [
  ...source.matchAll(/'(?:\\.|[^'\\])*'/g),
  ...source.matchAll(/"(?:\\.|[^"\\])*"/g),
  ...source.matchAll(/`(?:\\.|[^`\\])*`/g)
].map((match) => match[0]).join('\n');

const forbiddenInLiterals = [
  /dmx/i,
  /art-?net/i,
  /sacn/i,
  /\be1\.?31/i,
  /:6454\b/,
  /:5568\b/,
  /\b6454\b/,
  /\b5568\b/,
  /enttec/i
];

for (const pattern of forbiddenInLiterals) {
  if (pattern.test(literals)) {
    throw new Error(`forbidden MANNI lighting endpoint in a string literal: ${pattern}`);
  }
}

const apiMatch = executable.match(/window\.MANNI\s*=\s*Object\.freeze\(\{([\s\S]*?)\}\);/);
if (!apiMatch) throw new Error('public MANNI API declaration not found');

const api = apiMatch[1].split(',').map((entry) => entry.match(/\b([A-Za-z_$][\w$]*)/)[1]);
const expected = ['LIMITS', 'STATES', 'getSnapshot', 'getState', 'render', 'setBpm', 'setGain', 'setState'].sort();
if (JSON.stringify(api.sort()) !== JSON.stringify(expected)) {
  throw new Error(`unexpected public API surface: ${api.join(', ')}`);
}
NODE

# I1/I2/I4/I5/I6: executable boundary contract.
node --experimental-default-type=module --test tests/manni-boundary.test.js 2>/dev/null || node --test tests/manni-boundary.test.js

printf 'MANNI_BOUNDARY_INVARIANT I1..I6 passed.\n'
