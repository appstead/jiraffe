// What jiraffe has for you, as Claudestrator asks for it each minute, and the words it says it in.
import assert from 'node:assert/strict';
import test from 'node:test';

import { NewsReader } from '../src/server/news.js';
import type { Card, IssueTask, Proposed, Run } from '../src/shared/api.js';
import { listed, proposalWords, readyToStart } from '../src/shared/words.js';

const filled: Card['filled'] = { description: true, acceptance: true, estimate: true, components: true, labels: true, assignee: true, priority: true, fixVersions: true, dueDate: true, parent: true };
const card = (key: string, over: Partial<Card> = {}): Card => ({ key, summary: `Do ${key}`, type: { name: 'Story', subtask: false }, status: { id: '1', name: 'To Do', category: 'todo' }, priority: null, assignee: null, reporter: null, labels: [], components: [], estimate: 3, parent: null, subtasks: { done: 0, total: 0 }, flagged: false, updated: '', created: '', text: '', filled, ...over });
const run = (over: Partial<Run> = {}): Run => ({ id: 'r1', kind: 'suggest', engine: 'claude', issue: { key: 'ACME-9', summary: 'Refunds', url: '' }, state: 'running', status: '', startedAt: '', ...over });

function reader({ runs = [], tasks = [], cards = [] }: { runs?: Run[]; tasks?: Pick<IssueTask, 'key'>[]; cards?: Card[] } = {}) {
  const at = { now: 0, reads: 0, fail: false };
  const news = new NewsReader({
    runs: async () => runs,
    tasks: async () => tasks as IssueTask[],
    mine: async () => {
      at.reads++;
      if (at.fail) throw new Error('not signed in');
      return cards;
    },
    required: async () => ['estimate'],
    now: () => at.now,
  });
  return { at, news };
}

test('news: a proposal waits for you, before your cards that are ready to start', async () => {
  const changes: Proposed[] = [{ field: 'acceptance', before: '', after: '- a\n- b' }, { field: 'estimate', before: null, after: 1 }];
  const n = await reader({ runs: [run({ state: 'proposal', proposal: { notes: '', changes } })], cards: [card('ACME-1')] }).news.read();
  assert.deepEqual([n?.title, n?.count, n?.tone], ['1 proposal to look at', 1, 'you']);
  assert.deepEqual(n?.items, [
    { page: 'board', id: 'run:r1', title: 'ACME-9 has a proposal', text: '2 acceptance criteria and an estimate of 1 point: Refunds', action: 'Look' },
    { page: 'mine', id: 'ACME-1', title: 'Do ACME-1', text: 'ACME-1 · ready to start · 3 points', action: 'Open' },
  ]);
});

test('news: a card is ready when nobody began it, it has what a card must, and no task of it runs', async () => {
  const cards = [card('ACME-1'), card('ACME-2', { filled: { ...filled, estimate: false } }), card('ACME-3', { status: { id: '3', name: 'Doing', category: 'progress' } }), card('ACME-4'), card('ACME-5', { estimate: null })];
  const n = await reader({ cards, tasks: [{ key: 'ACME-4' }] }).news.read();
  assert.deepEqual([n?.title, n?.tone, n?.items.map((i) => i.id)], ['2 cards of yours ready to start', 'plain', ['ACME-1', 'ACME-5']]);
  assert.equal(n?.items[1]!.text, 'ACME-5 · ready to start');
  assert.equal(readyToStart(card('ACME-1'), []), false, 'with nothing asked of a card, nothing says it is ready');
});

test('news: nothing for you: what works is told; nothing at all, no news', async () => {
  assert.deepEqual(await reader({ runs: [run()] }).news.read(), { title: 'An agent works on ACME-9', count: 1, tone: 'run', items: [] });
  assert.equal((await reader({ runs: [run(), run({ id: 'r2', state: 'queued' })] }).news.read())?.title, '2 agents at work');
  assert.equal(await reader({ runs: [run({ engine: 'claudestrator' }), run({ state: 'applied' })] }).news.read(), null, "a task is Claudestrator's own news");
});

test('news: Jira is read once in five minutes, at once after a change here, and again after a failure', async () => {
  const { at, news } = reader({ cards: [card('ACME-1')] });
  await news.read();
  at.now = 299_000;
  await news.read();
  assert.equal(at.reads, 1);
  news.forget();
  at.fail = true;
  assert.equal(await news.read(), null);
  at.fail = false;
  assert.equal((await news.read())?.count, 1, 'signed in meanwhile');
  assert.equal(at.reads, 3);
});

test('words: a proposal in a sentence, whatever it holds', () => {
  assert.equal(proposalWords([{ field: 'acceptance', before: '', after: '1. a\n2) b\n* c' }, { field: 'estimate', before: null, after: 3 }]), '3 acceptance criteria and an estimate of 3 points');
  assert.equal(proposalWords([{ field: 'acceptance', before: '', after: 'It works.' }, { field: 'description', before: 'x', after: 'y' }, { field: 'summary', before: 'a', after: 'b' }]), 'Acceptance criteria, a rewritten description and a new summary');
  assert.equal(proposalWords([{ field: 'acceptance', before: '', after: '- one' }, { field: 'description', before: '', after: 'y' }]), '1 acceptance criterion and a description');
  assert.equal(proposalWords([{ field: 'labels', before: [], after: ['a', 'b'] }, { field: 'components', before: [], after: ['api'] }, { field: 'priority', before: null, after: 'High' }, { field: 'comment', after: 'x' }, { field: 'subtasks', after: [{ summary: 's', description: '' }] }]), '2 labels, 1 component, priority High, a comment and 1 sub-task');
  assert.deepEqual([listed([]), listed(['a']), proposalWords([])], ['', 'a', '']);
});
