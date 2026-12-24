import './dom';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { IssueTask, TaskStep } from '../../src/shared/api';
import { lanesOf, taskLook } from '../../src/ui/task';

const step = (status: string, agent = '', repo = ''): TaskStep => ({ kind: agent ? 'agent' : 'human', status, agent, repo });
const task = (over: Partial<IssueTask>): IssueTask => ({ key: 'ACME-1', taskId: 'ACME-1', state: 'running', status: 'Running', steps: [], prs: {}, ...over });
const says = (over: Partial<IssueTask>): string | null => {
  const l = taskLook(task(over));
  return l && `${l.tone}: ${l.text}`;
};

test('task: a card says what its task waits for, who works on it, or what came of it', () => {
  assert.equal(says({ state: 'waiting', status: 'Plan approval' }), 'you: Plan waits for you');
  assert.equal(says({ state: 'waiting', status: 'Checks are red' }), 'you: Checks are red');
  assert.equal(says({ state: 'waiting', status: '' }), 'you: Waits for you');
  assert.equal(says({ status: 'Asks your permission' }), 'you: Asks your permission');
  assert.equal(says({ steps: [step('done', 'planner'), step('running', 'developer', 'api'), step('running', 'developer', 'web')] }), 'run: 2 developers at work');
  assert.equal(says({ steps: [step('running', 'code-reviewer')] }), 'run: Code reviewer at work');
  assert.equal(says({ steps: [step('running', 'reviewer'), step('running', 'tester')] }), 'run: 2 agents at work');
  assert.equal(says({ status: 'Queued' }), 'run: Queued', 'no agent yet: what Claudestrator calls it');
  assert.equal(says({ state: 'failed', status: 'Run failed' }), 'bad: Run failed');
  assert.equal(says({ state: 'stopped', status: '' }), 'plain: Stopped');
  assert.equal(says({ state: 'done', status: 'PRs opened', prs: { web: 'https://github.com/acme/web/pull/218', api: 'https://git.acme.com/x' } }), 'plain: web #218, api');
  assert.equal(says({ state: 'done', status: 'Kept local' }), null);
});

test('task: an agent in several repositories at once is one place of the way, a mark for each', () => {
  const lanes = lanesOf([step('done', 'planner'), step('waiting'), step('running', 'developer', 'api'), step('running', 'developer', 'web'), step('pending', 'reviewer', 'web'), step('pending', 'reviewer', 'web')]);
  assert.deepEqual(lanes.map((l) => l.length), [1, 1, 2, 1, 1]);
});
