import './dom';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fireEvent, screen, waitFor, within } from '@testing-library/preact';

import type { Connection } from '../../src/shared/api';
import { board, card, CONNECTED, issue, prefs, run } from './fixtures';
import { fakeServer } from './server';
import { absent } from './view';

// Inside a Claudestrator that draws the header over the page (&bar=1), opened at an issue from its Home.
history.replaceState(null, '', '/?token=fr4me&embed=1&bar=1&page=board&item=ACME-1');
type Said = { type: string } & Record<string, unknown>;
const posted: Said[] = [];
window.parent.postMessage = ((message: Said) => void posted.push(message)) as typeof window.postMessage;
const last = (type: string): Said | undefined => posted.filter((m) => m.type === `claudestrator:${type}`).at(-1);
const used = (type: string, data: Record<string, unknown>, source: Window | null = window.parent): boolean => window.dispatchEvent(new MessageEvent('message', { data: { type: `claudestrator:${type}`, ...data }, source }));
interface Steps { title: string; text: string; steps: { title: string; state: string; action?: { id: string } }[]; actions: { id: string }[] }
const setup = (): Steps | null => (last('setup')?.['setup'] ?? null) as Steps | null;
interface Item { id: string; kind: string; label?: string; options?: { id: string; label: string; on: boolean }[] }
const bar = (): Item[] => (last('bar')?.['items'] ?? []) as Item[];

const out: Connection = { site: 'https://acme.atlassian.net', email: null, from: null, me: null };
const ready = card('ACME-3', { summary: 'Promo codes' });
const server = fakeServer({
  overview: () => ({ root: '/ws', version: '0.2.0', tools: { claude: true, claudestrator: { command: 'claudestrator', workspace: '/ws' } }, connection: out, prefs: prefs({ required: ['estimate'] }) }),
  setPrefs: ({ prefs: p }) => p,
  connect: () => CONNECTED,
  disconnect: () => out,
  boards: ({ query }) => (query ? [{ id: 9, name: 'Far board', type: 'kanban', project: null }] : [{ id: 7, name: 'Shop', type: 'scrum', project: null }, { id: 8, name: 'Platform', type: 'kanban', project: null }]),
  board: ({ source }) => board([card('ACME-1', { summary: 'Guest checkout' }), card('ACME-2', { summary: 'Refunds', estimate: null, filled: { ...ready.filled, estimate: false } }), ready], { name: source.kind === 'board' && source.id === 8 ? 'Platform' : 'Shop', sprints: ['sprint 24'] }),
  runs: () => [run({ proposal: { notes: '', changes: [{ field: 'estimate', before: null, after: 3 }] } })],
  tasks: () => [{ key: 'ACME-1', taskId: 'ACME-1', state: 'waiting', status: 'Plan approval', prs: {}, steps: [{ kind: 'agent', status: 'done', agent: 'planner', repo: '' }, { kind: 'human', status: 'waiting', agent: '', repo: '' }] }],
  issue: ({ key }) => issue(key),
});
await import('../../src/ui/main');

test('host: not signed in, Claudestrator is told the steps left, and the page itself shows none until one is pressed there', async () => {
  await waitFor(() => assert.ok(setup()));
  assert.equal(setup()!.title, 'Jira needs one more step');
  assert.deepEqual(setup()!.steps.map((s) => [s.title, s.state, s.action?.id ?? null]), [['jiraffe is installed', 'done', null], ['Your site is known', 'done', null], ['Sign in to Atlassian', 'now', 'sign-in'], ['Pick a board', 'later', null]]);
  absent(document.querySelector('.topbar'), "the page's own header");
  absent(document.querySelector('.setup'));
  used('setup-used', { id: 'token' });
  assert.deepEqual(last('open-url'), { type: 'claudestrator:open-url', url: 'https://id.atlassian.com/manage-profile/security/api-tokens' });
  assert.ok(setup(), 'creating a token leaves the steps where they are');
  assert.deepEqual([server.of('board'), server.of('boards')], [[], []], 'Jira is asked nothing');
});

test('host: signing in and picking a board are done on the page, one after the other', async () => {
  used('setup-used', { id: 'sign-in' }, null);
  absent(document.querySelector('.setup'), 'the steps: only its host is heard');
  used('setup-used', { id: 'sign-in' });
  fireEvent.input(await screen.findByLabelText('Atlassian account email'), { target: { value: 'me@example.com' } });
  await waitFor(() => assert.equal(setup(), null, 'Claudestrator shows the page'));
  fireEvent.input(screen.getByLabelText(/API token/), { target: { value: 'tok-123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  fireEvent.click(await screen.findByText('Shop'));
  await screen.findByText('Promo codes');
  absent(document.querySelector('.setup'));
});

test('host: it opens at the issue it was opened for', async () => {
  const drawer = await screen.findByRole('dialog', { name: 'ACME-1' });
  fireEvent.click(within(drawer).getByRole('button', { name: 'Close' }));
  await waitFor(() => absent(screen.queryByRole('dialog', { name: 'ACME-1' }), 'the drawer'));
});

test("host: the board and the refresh are in Claudestrator's header; what is used there acts here", async () => {
  await waitFor(() => assert.equal(bar()[0]?.label, 'Shop, sprint 24'));
  await waitFor(() => assert.deepEqual(bar()[0]?.options, [{ id: '7', label: 'Shop', on: true }, { id: '8', label: 'Platform', on: false }, { id: 'find', label: 'Find a board…', on: false }]));
  assert.deepEqual(bar().map((i) => [i.id, i.kind]), [['board', 'menu'], ['refresh', 'button']]);
  used('bar-used', { id: 'refresh' });
  await waitFor(() => assert.equal(server.of('board').at(-1)?.refresh, true));
  used('bar-used', { id: 'board', value: '8' });
  await waitFor(() => assert.deepEqual(server.of('board').at(-1)?.source, { kind: 'board', id: 8 }));
  await waitFor(() => assert.equal(bar()[0]?.label, 'Platform, sprint 24'));
});

test('host: a board that is not in its menu is found in a dialog', async () => {
  used('bar-used', { id: 'board', value: 'find' });
  const dialog = await screen.findByRole('dialog', { name: 'Find a board' });
  fireEvent.input(within(dialog).getByLabelText('Find a board'), { target: { value: 'far' } });
  fireEvent.click(await within(dialog).findByText('Far board'));
  await waitFor(() => assert.deepEqual(server.of('board').at(-1)?.source, { kind: 'board', id: 9 }));
  absent(screen.queryByRole('dialog', { name: 'Find a board' }), 'the dialog');
  await waitFor(() => assert.equal(bar()[0]?.options?.find((o) => o.on)?.id, '9', 'though Jira did not list it at first'));
});

test('host: a card shows its task and opens it; one that has all it must is ready to start; the toggle leaves the others', async () => {
  const line = await screen.findByText('Plan waits for you');
  assert.deepEqual([...document.querySelectorAll('[data-key="ACME-1"] .way i')].map((i) => i.className), ['ok', 'you']);
  fireEvent.click(line);
  assert.deepEqual(last('open-task'), { type: 'claudestrator:open-task', taskId: 'ACME-1' });
  absent(screen.queryByRole('dialog', { name: 'ACME-1' }), "the card's issue");
  assert.deepEqual([...document.querySelectorAll('.jcard')].filter((c) => c.textContent?.includes('Ready to start')).map((c) => c.getAttribute('data-key')), ['ACME-3'], 'not one whose task runs');

  const only = screen.getByRole('button', { name: /Only incomplete/ });
  assert.match(only.textContent ?? '', /1$/);
  fireEvent.click(only);
  await waitFor(() => assert.deepEqual([...document.querySelectorAll('.jcard')].map((c) => c.getAttribute('data-key')), ['ACME-2']));
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  await screen.findByText('Promo codes');
});

test('host: a proposal is news at once, and may be dismissed once you say so', async () => {
  assert.ok(last('news'));
  server.set({ dismissRun: () => null, runs: () => [] });
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Discard this proposal?' })).getByRole('button', { name: 'Discard' }));
  await waitFor(() => assert.deepEqual(server.of('dismissRun'), [{ id: 'r1' }]));
  await waitFor(() => absent(document.querySelector('.dock'), 'the bar'));
});

test('host: signing out is in the menu of the board, as the header is not the page\'s; the steps are back', async () => {
  fireEvent.click(screen.getByRole('button', { name: "What a card must have, and the agents' model" }));
  fireEvent.click(await screen.findByText('Sign out…'));
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Sign out of Jira?' })).getByRole('button', { name: 'Sign out' }));
  await waitFor(() => assert.equal(setup()?.steps.find((s) => s.state === 'now')?.title, 'Sign in to Atlassian'));
});
