// Agents on issues: a proposal is only words until the page applies it; an applied text never overwrites a change
// made in Jira since the agent read the issue; a Claudestrator task is followed to its end.
import assert from 'node:assert/strict';
import test from 'node:test';

import type { IssueTask, Run } from '../src/shared/api.js';
import { Agents } from '../src/server/agents.js';
import { ApiError } from '../src/server/errors.js';
import type { Live, Spawner } from '../src/server/exec.js';
import { FIELDS, fakeJira, issueJson, Status } from './fake-jira.js';

const task = (taskId: string, over: Partial<IssueTask> = {}): IssueTask => ({ key: 'ACME-1', taskId, state: 'running', status: 'Running', steps: [], prs: {}, ...over });

const OPTIONS = { model: 'sonnet', effort: 'low' as const };

/** Claude Code that answers with `answer` as its structured output, after `delay` ms. */
function fakeClaude(answer: unknown, delay = 0): Spawner & { calls: { args: readonly string[]; input: string }[] } {
  const calls: { args: readonly string[]; input: string }[] = [];
  return {
    calls,
    spawn(_cmd, args, { input = '', signal }): Live {
      calls.push({ args, input });
      const lines: ((l: string) => void)[] = [];
      const exits: ((e: { code: number; timedOut: boolean }) => void)[] = [];
      const t = setTimeout(() => {
        lines.forEach((f) => f(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Reading.' }] } })));
        lines.forEach((f) => f(JSON.stringify({ type: 'result', structured_output: answer })));
        exits.forEach((f) => f({ code: 0, timedOut: false }));
      }, delay);
      signal?.addEventListener('abort', () => {
        clearTimeout(t);
        exits.forEach((f) => f({ code: -1, timedOut: false }));
      });
      return { onLine: (f) => void lines.push(f), onExit: (f) => void exits.push(f) };
    },
  };
}

const ANSWER = { summary: null, description: null, acceptance: '- exports CSV', estimate: 3, components: null, labels: null, priority: null, comment: null, subtasks: null, notes: 'From the summary.' };

function world({ updated = () => '2026-12-01T10:00:00.000+0000' }: { updated?: () => string } = {}) {
  return fakeJira({
    'GET /rest/api/3/field': () => FIELDS,
    'GET /rest/api/3/issue/ACME-1': () => issueJson('ACME-1', { updated: updated() }),
    'GET /rest/api/3/issue/ACME-1/editmeta': () => ({ fields: { description: {}, customfield_10016: {}, components: { allowedValues: [{ name: 'api' }] }, priority: { allowedValues: [{ name: 'High' }] } } }),
    'GET /rest/api/3/issue/ACME-1/transitions': () => ({ transitions: [] }),
    'POST /rest/api/3/search/jql': () => ({ issues: [], isLast: true }),
    'PUT /rest/api/3/issue/ACME-1': () => new Status(204, undefined),
  });
}

async function settled(agents: Agents, id: string): Promise<Run> {
  for (let i = 0; i < 200; i++) {
    const r = (await agents.list()).find((x) => x.id === id)!;
    if (r.state !== 'queued' && r.state !== 'running') return r;
    await new Promise((d) => setTimeout(d, 5));
  }
  throw new Error('the run never settled');
}

test('agents: a fill proposes what the issue lacks, with no tools and none of the folder\'s settings, and writes nothing', async () => {
  const w = world();
  const claude = fakeClaude(ANSWER);
  const agents = new Agents({ jira: async () => w.jira, spawner: claude, claudestrator: null, claude: 'claude', root: '/ws' });
  const run = await agents.suggest({ key: 'ACME-1', mode: 'fill', fields: [], instruction: '', grounded: false, board: null, options: OPTIONS });
  const done = await settled(agents, run.id);
  assert.equal(done.state, 'proposal');
  assert.deepEqual(done.proposal?.changes.map((c) => c.field), ['acceptance', 'estimate']);
  const args = claude.calls[0]!.args;
  assert.equal(args[args.indexOf('--tools') + 1], '');
  assert.ok(args.includes('--strict-mcp-config') && args[args.indexOf('--setting-sources') + 1] === '');
  assert.match(claude.calls[0]!.input, /Fill in the parts of this issue that are empty/);
  assert.equal(w.of('PUT /rest/api/3/issue/ACME-1').length, 0, 'nothing reaches Jira before Apply');
  assert.match(agents.log(run.id, 0).text, /Reading\./);
});

test('agents: a grounded run may only read the workspace', async () => {
  const w = world();
  const claude = fakeClaude(ANSWER);
  const agents = new Agents({ jira: async () => w.jira, spawner: claude, claudestrator: null, claude: 'claude', root: '/ws' });
  await settled(agents, (await agents.suggest({ key: 'ACME-1', mode: 'ask', fields: [], instruction: 'Tighten it', grounded: true, board: null, options: OPTIONS })).id);
  const args = claude.calls[0]!.args;
  assert.equal(args[args.indexOf('--tools') + 1], 'Read,Grep,Glob');
});

test('agents: apply writes the picked changes; a text is not written over a change made in Jira since', async () => {
  let stamp = '2026-12-01T10:00:00.000+0000';
  const w = world({ updated: () => stamp });
  const agents = new Agents({ jira: async () => w.jira, spawner: fakeClaude(ANSWER), claudestrator: null, claude: 'claude', root: '/ws' });
  const a = await settled(agents, (await agents.suggest({ key: 'ACME-1', mode: 'fill', fields: [], instruction: '', grounded: false, board: null, options: OPTIONS })).id);
  stamp = '2026-12-02T09:00:00.000+0000';
  await assert.rejects(agents.apply(a.id, [{ field: 'acceptance', after: '- exports CSV' }]), (e: unknown) => e instanceof ApiError && e.code === 'stale');
  const r = await agents.apply(a.id, [{ field: 'estimate', after: 5 }]);
  assert.equal(r.run.state, 'applied');
  assert.deepEqual((w.of('PUT /rest/api/3/issue/ACME-1')[0]?.body as { fields: object }).fields, { customfield_10016: 5 });
  await assert.rejects(agents.apply(a.id, [{ field: 'estimate', after: 5 }]), (e: unknown) => e instanceof ApiError && e.code === 'not_a_proposal');
});

test('agents: three work at once, the rest wait; a waiting one stops without starting', async () => {
  const w = world();
  const claude = fakeClaude(ANSWER, 40);
  const agents = new Agents({ jira: async () => w.jira, spawner: claude, claudestrator: null, claude: 'claude', root: '/ws' });
  const req = { key: 'ACME-1', mode: 'ask' as const, fields: [], instruction: 'x', grounded: false, board: null, options: OPTIONS };
  const runs = await Promise.all([1, 2, 3, 4].map(() => agents.suggest(req)));
  await new Promise((d) => setTimeout(d, 15));
  assert.equal(claude.calls.length, 3);
  await agents.stop(runs[3]!.id);
  await Promise.all(runs.slice(0, 3).map((r) => settled(agents, r.id)));
  await new Promise((d) => setTimeout(d, 20));
  assert.equal(claude.calls.length, 3, 'the stopped one never started');
  assert.equal((await agents.list()).find((r) => r.id === runs[3]!.id)?.state, 'stopped');
});

test('agents: a Claudestrator task starts on the issue\'s link and is followed to its end', async () => {
  const w = world();
  let state = 'waiting';
  const started: string[] = [];
  const agents = new Agents({
    jira: async () => w.jira,
    spawner: fakeClaude(ANSWER),
    claude: 'claude',
    root: '/ws',
    pollMs: 0,
    claudestrator: {
      scenarios: async () => [{ id: 'deliver', label: 'Deliver', description: '' }],
      start: async ({ url }) => (started.push(url), { taskId: 't1', running: false, created: true }),
      tasks: async () => new Map([['t1', task('t1', { state: state as IssueTask['state'], status: 'plan to approve' })]]),
      stop: async () => undefined,
    },
  });
  await assert.rejects(agents.startTask({ key: 'ACME-1', scenario: 'nope' }), ApiError);
  const run = await agents.startTask({ key: 'ACME-1', scenario: 'deliver' });
  assert.deepEqual(started, ['https://acme.atlassian.net/browse/ACME-1']);
  assert.match((await agents.list())[0]!.status, /waits for you/);
  state = 'done';
  assert.equal((await agents.list()).find((r) => r.id === run.id)?.state, 'done');
});

test('agents: an issue has one task on its card: the one at work, else the last; Claudestrator is asked once in a while', async () => {
  let asked = 0;
  const list = [task('ACME-1-check', { state: 'done' }), task('ACME-1'), task('ACME-2', { key: 'ACME-2', state: 'done' }), task('ACME-2-old', { key: 'ACME-2', state: 'failed' }), task('T-1', { key: '' })];
  const w = world();
  const cs = { scenarios: async () => [], start: async () => ({ taskId: 'x', running: false, created: true }), stop: async () => undefined, tasks: async () => (asked++, new Map(list.map((t) => [t.taskId, t]))) };
  const of = (claudestrator: typeof cs | null): Agents => new Agents({ jira: async () => w.jira, spawner: fakeClaude(ANSWER), claude: 'claude', root: '/ws', claudestrator });
  const agents = of(cs);
  assert.deepEqual((await agents.tasks()).map((t) => [t.key, t.taskId]), [['ACME-1', 'ACME-1'], ['ACME-2', 'ACME-2']]);
  await agents.tasks();
  assert.equal(asked, 1);
  assert.deepEqual(await of(null).tasks(), [], 'none without it');
  assert.deepEqual(await of({ ...cs, tasks: async () => Promise.reject(new Error('it is busy')) }).tasks(), [], 'nor when it does not say');
});
