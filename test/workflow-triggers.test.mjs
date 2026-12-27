import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const workflowsDir = join(root, '.github', 'workflows');
const policyMarker = '# actions-event-policy: allowed';

const blockedByDefault = ['pull_request_target'];

function workflowFiles() {
  return readdirSync(workflowsDir)
    .filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'))
    .sort();
}

function withoutComments(source) {
  return source
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n');
}

test('no workflow relies on an Actions event that is blocked by default', () => {
  const offenders = [];
  for (const name of workflowFiles()) {
    const source = readFileSync(join(workflowsDir, name), 'utf8');
    const active = withoutComments(source);
    const used = blockedByDefault.filter((event) => new RegExp(`\\b${event}\\b`).test(active));
    if (used.length && !source.includes(policyMarker)) {
      offenders.push(`${name} (${used.join(', ')})`);
    }
  }
  assert.deepEqual(offenders, [], [
    'GitHub blocks pull_request_target by default in affected public repositories since 2026-12-02:',
    'runs end in startup_failure with zero jobs and no log. Either use pull_request, or create an',
    `Actions event policy that allows the event for the workflow file and record "${policyMarker}".`
  ].join('\n'));
});

test('greetings.yml greets through events that run without an event policy', () => {
  const source = readFileSync(join(workflowsDir, 'greetings.yml'), 'utf8');
  const active = withoutComments(source);

  assert.match(active, /^on:\s*$/m, 'greetings.yml declares its triggers as an on: mapping');
  assert.match(active, /^\s+issues:\s*$/m, 'greetings.yml keeps the issues trigger');
  assert.match(active, /^\s+pull_request:\s*$/m, 'greetings.yml greets pull requests through pull_request');
  assert.doesNotMatch(active, /pull_request_target/, 'pull_request_target is blocked by default since 2026-12-02');

  assert.match(
    active,
    /github\.event\.pull_request\.head\.repo\.full_name == github\.repository/,
    'fork pull requests are skipped instead of failing on a read-only token'
  );
});

test('workflow inventory lists every tracked workflow exactly once', () => {
  const inventory = readFileSync(join(root, 'docs', 'WORKFLOW_INVENTORY.md'), 'utf8');
  const rows = [...inventory.matchAll(/^\|[^|]+\|\s*`([\w.-]+\.ya?ml)`\s*\|/gm)]
    .map((match) => match[1]);
  assert.deepEqual(
    rows.sort(),
    workflowFiles(),
    'Update the inventory in the same PR when adding, renaming or removing a workflow.'
  );
});
