// Claudestrator through its command line: the scenarios an issue can start, and the answers of `start`.
import assert from 'node:assert/strict';
import test from 'node:test';

import { parseScenarios, parseStarted, parseTasks } from '../src/server/claudestrator.js';

test('claudestrator: a scenario that only reviews pull requests is not offered for an issue', () => {
  assert.deepEqual(parseScenarios([{ id: 'deliver', label: 'Deliver', takesPr: false }, { id: 'ccpr-review', label: 'Review', takesPr: true }, { id: 'old' }, { label: 'no id' }]).map((s) => s.id), ['deliver', 'old']);
});

test('claudestrator: start and tasks are read field by field', () => {
  assert.deepEqual(parseStarted({ taskId: 't1', skipped: 'running', created: false }), { taskId: 't1', running: true, created: false });
  assert.throws(() => parseStarted({}));
  const tasks = parseTasks([{ taskId: 't1', state: 'waiting', status: 'plan' }, { taskId: 't2', state: 'whatever' }]);
  assert.deepEqual([tasks.get('t1')?.state, tasks.get('t2')?.state], ['waiting', 'running']);
});

test('claudestrator: a task names its issue, its steps and pull requests; from an older one the key is read off the id', () => {
  const tasks = parseTasks([
    { taskId: 'ACME-7', state: 'running', issue: 'ACME-7', steps: [{ kind: 'intake', status: 'done' }, { kind: 'agent', status: 'running', agent: 'developer', repo: 'web' }], prs: { web: 'https://github.com/acme/web/pull/2', api: 4 } },
    { taskId: 'ACME-8-check', state: 'done' },
    { taskId: 'T-20261224-1015', state: 'done' },
  ]);
  assert.deepEqual([...tasks.values()].map((t) => t.key), ['ACME-7', 'ACME-8', '']);
  assert.deepEqual(tasks.get('ACME-7')!.steps, [{ kind: 'intake', status: 'done', agent: '', repo: '' }, { kind: 'agent', status: 'running', agent: 'developer', repo: 'web' }]);
  assert.deepEqual(tasks.get('ACME-7')!.prs, { web: 'https://github.com/acme/web/pull/2' });
});
