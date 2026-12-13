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
