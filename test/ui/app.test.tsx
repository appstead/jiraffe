import './dom';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fireEvent, screen, waitFor, within } from '@testing-library/preact';

import { board, card, CONNECTED, issue, prefs, run } from './fixtures';
import { fakeServer } from './server';
import { absent } from './view';

// The page on its own, connected, its last board kept by the server from before.
const cards = [card('ACME-1', { summary: 'Export invoices' }), card('ACME-2', { summary: 'Fix login', estimate: null, filled: { ...card('x').filled, estimate: false }, status: { id: '3', name: 'In Progress', category: 'progress' } }), card('ACME-3', { summary: 'Ship it', status: { id: '5', name: 'Done', category: 'done' } })];
const server = fakeServer({
  overview: () => ({ root: '/ws', version: '0.1.0', tools: { claude: true, claudestrator: null }, connection: CONNECTED, prefs: prefs({ board: 7, required: ['description', 'estimate'] }) }),
  setPrefs: ({ prefs: p }) => p,
  board: () => board(cards),
  boards: () => [{ id: 7, name: 'Team board', type: 'kanban', project: { key: 'ACME', name: 'Acme' } }],
  runs: () => [run({ proposal: { notes: 'From the summary.', changes: [{ field: 'estimate', before: null, after: 3 }, { field: 'comment', after: 'Which browsers?' }] } })],
  issue: ({ key }) => issue(key),
  issueMeta: () => ({ editable: { summary: true, description: true, priority: true }, components: [], priorities: ['High', 'Medium'], versions: [], transitions: [{ id: '21', name: 'Start', to: { id: '3', name: 'In Progress', category: 'progress' } }] }),
  move: () => ({ status: { id: '5', name: 'Done', category: 'done' } }),
});
const posted: unknown[] = [];
window.parent.postMessage = ((message: unknown) => void posted.push(message)) as typeof window.postMessage;
await import('../../src/ui/main');
await screen.findByText('Export invoices');

const column = (name: string): HTMLElement => document.querySelector(`section.column[aria-label="${name}"]`) as HTMLElement;

test('app: the board is its columns with their cards, and a card says what it lacks', () => {
  assert.deepEqual([...document.querySelectorAll('.column-name')].map((e) => e.textContent), ['To Do', 'In Progress', 'Done']);
  assert.ok(within(column('In Progress')).getByText('Fix login'));
  const fix = document.querySelector('[data-key="ACME-2"]')!;
  assert.deepEqual([...fix.querySelectorAll('.miss')].map((e) => e.textContent), ['Estimate']);
  absent(document.querySelector('[data-key="ACME-1"] .miss'), 'a complete card\'s chips');
  absent(document.querySelector('.jcard-menu'), 'a card\'s Claudestrator menu, outside Claudestrator');
  assert.equal(document.title, 'Board · jiraffe');
});

test('app: the text filter hides what does not match, at once', async () => {
  const search = document.querySelector('[data-search]') as HTMLInputElement;
  fireEvent.input(search, { target: { value: 'login' } });
  await waitFor(() => absent(screen.queryByText('Export invoices'), 'Export invoices'));
  assert.ok(screen.getByText('Fix login'));
  fireEvent.input(search, { target: { value: '' } });
  await screen.findByText('Export invoices');
});

test('app: a card dropped on another column is moved there by a transition', async () => {
  const fix = document.querySelector('[data-key="ACME-2"]') as HTMLElement;
  fireEvent.dragStart(fix, { dataTransfer: { setData: () => undefined, getData: () => 'ACME-2' } });
  fireEvent.dragOver(column('Done'));
  fireEvent.drop(column('Done'), { dataTransfer: { getData: () => 'ACME-2' } });
  await waitFor(() => assert.deepEqual(server.of('move'), [{ key: 'ACME-2', statuses: ['5'] }]));
  await waitFor(() => assert.ok(within(column('Done')).getByText('Fix login')));
});

test('app: a card opens with everything of its issue', async () => {
  fireEvent.click(screen.getByText('Export invoices'));
  const drawer = await screen.findByRole('dialog', { name: 'ACME-1' });
  await within(drawer).findByText('First comment');
  assert.ok(within(drawer).getByText('ACME-1', { selector: 'strong' }), 'the description, drawn from Jira\'s document');
  assert.ok(within(drawer).getByText('Core'), 'a custom field in words');
  assert.ok(within(drawer).getByText('Sprint 4'));
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => absent(screen.queryByRole('dialog', { name: 'ACME-1' }), 'the drawer'));
});

test('app: a proposal is reviewed and applied only with what was picked', async () => {
  server.set({
    applyRun: ({ id }) => ({ run: run({ id, state: 'applied' }), outcomes: [{ what: 'estimate', ok: true, message: 'estimate saved' }] }),
  });
  assert.ok(await screen.findByText('An estimate of 3 points and a comment. Nothing is written to Jira until you apply it.'));
  fireEvent.click(screen.getByRole('button', { name: 'Look and apply' }));
  const dialog = await screen.findByRole('dialog', { name: 'ACME-2: what the agent proposes' });
  assert.ok(within(dialog).getByText('From the summary.'));
  fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Comment' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Apply 1 to Jira' }));
  await waitFor(() => assert.deepEqual(server.of('applyRun'), [{ id: 'r1', changes: [{ field: 'estimate', before: null, after: 3 }], confirmed: true }]));
});

test('app: the open issue starts a Claudestrator scenario once you say so, and stars it as the one picked last', async () => {
  server.set({
    scenarios: () => [{ id: 'deliver', label: 'Deliver', description: 'Plan, code, review, draft PRs.' }, { id: 'readiness', label: 'Check readiness', description: 'Changes nothing.' }],
    startTask: ({ key, scenario }) => run({ id: 't1', kind: 'task', engine: 'claudestrator', issue: { key, summary: 'Export invoices', url: `https://acme.atlassian.net/browse/${key}` }, scenario, taskId: key, state: 'running', status: `started in Claudestrator (${scenario})` }),
  });
  fireEvent.click(screen.getByText('Export invoices'));
  const drawer = await screen.findByRole('dialog', { name: 'ACME-1' });
  const agents = async (): Promise<HTMLElement> => (fireEvent.click(await within(drawer).findByRole('button', { name: 'Agents' })), within(drawer).findByRole('menu'));
  fireEvent.click(within(await agents()).getByText('Show scenarios'));
  fireEvent.click(await within(drawer).findByText('Deliver'));
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Start Deliver on ACME-1?' })).getByRole('button', { name: 'Start' }));
  await waitFor(() => assert.deepEqual(server.of('startTask'), [{ key: 'ACME-1', scenario: 'deliver' }]));
  await screen.findByText('ACME-1: started in Claudestrator (deliver)');
  await waitFor(() => assert.equal(server.of('setPrefs').at(-1)?.prefs.scenario, 'deliver', 'kept by the server'));
  const saved = server.of('setPrefs').length;

  await agents();
  assert.ok(await within(drawer).findByText('★ Deliver'), 'listed as read before, the one picked last starred');
  assert.equal(server.of('scenarios').length, 1, 'read once');
  assert.ok(within(drawer).getByText('Check readiness'));
  fireEvent.click(within(drawer).getByText('Check readiness'));
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Start Check readiness on ACME-1?' })).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => absent(screen.queryByRole('dialog', { name: 'Start Check readiness on ACME-1?' }), 'the question'));
  assert.equal(server.of('startTask').length, 1, 'cancelled: nothing more starts');
  assert.equal(server.of('setPrefs').length, saved, 'nor is it picked');
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => absent(screen.queryByRole('dialog', { name: 'ACME-1' }), 'the drawer'));
});

test('app: on its own, a shortcut is the browser\'s: nothing is posted to a window around it', () => {
  fireEvent.keyDown(document.body, { key: 'p', code: 'KeyP', keyCode: 80, metaKey: true, shiftKey: true });
  fireEvent.keyDown(document.body, { key: 'F1', code: 'F1', keyCode: 112 });
  assert.deepEqual(posted, []);
});
