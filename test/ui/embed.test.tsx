import './dom';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fireEvent, screen, waitFor, within } from '@testing-library/preact';

import { board, card, CONNECTED, run } from './fixtures';
import { fakeServer, Refusal } from './server';
import { absent } from './view';

// The page in Claudestrator's frame, which has the claudestrator command: as its plugin page opens it.
history.replaceState(null, '', '/?embed=1&page=board#token=t0k');
const posted: unknown[] = [];
window.parent.postMessage = ((message: unknown) => void posted.push(message)) as typeof window.postMessage;
localStorage.setItem('jiraffe-prefs', JSON.stringify({ board: 7, required: [] }));
const server = fakeServer({
  overview: () => ({ root: '/ws', version: '0.1.0', tools: { claude: true, claudestrator: { command: '/usr/local/bin/claudestrator', workspace: '/ws' } }, connection: CONNECTED }),
  board: () => board([card('ACME-1', { summary: 'Export invoices' })]),
  boards: () => [],
  runs: () => [],
  startTask: ({ key, scenario }) => run({ id: `t-${scenario}`, kind: 'task', engine: 'claudestrator', issue: { key, summary: 'Export invoices', url: `https://acme.atlassian.net/browse/${key}` }, scenario, taskId: key, state: 'running', status: `started in Claudestrator (${scenario})` }),
});
await import('../../src/ui/main');
await screen.findByText('Export invoices');

/** The card's menu, opened: its items by their titles. */
async function openMenu(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('button', { name: 'ACME-1: Claudestrator' }));
  return screen.findByRole('menu');
}

test("embed: a card's menu starts Claudestrator's Deliver on its issue, once you say so, without opening the card", async () => {
  const menu = await openMenu();
  assert.deepEqual(within(menu).getAllByRole('menuitem').map((b) => b.querySelector('b')?.textContent), ['Start deliver', 'Start check readiness']);
  fireEvent.click(within(menu).getByText('Start deliver'));
  const ask = await screen.findByRole('dialog', { name: 'Start Deliver on ACME-1?' });
  assert.deepEqual(server.of('startTask'), [], 'nothing starts before you say so');
  fireEvent.click(within(ask).getByRole('button', { name: 'Start' }));
  await waitFor(() => assert.deepEqual(server.of('startTask'), [{ key: 'ACME-1', scenario: 'deliver' }]));
  await screen.findByText('ACME-1: started in Claudestrator (deliver)');
  absent(screen.queryByRole('dialog', { name: 'ACME-1' }), "the card's drawer");
});

test("embed: a card's menu starts Check readiness, and a cancelled one starts nothing", async () => {
  fireEvent.click(within(await openMenu()).getByText('Start check readiness'));
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Start Check readiness on ACME-1?' })).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => absent(screen.queryByRole('dialog', { name: 'Start Check readiness on ACME-1?' }), 'the question'));
  assert.deepEqual(server.of('startTask').map((p) => p.scenario), ['deliver']);

  fireEvent.click(within(await openMenu()).getByText('Start check readiness'));
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Start Check readiness on ACME-1?' })).getByRole('button', { name: 'Start' }));
  await waitFor(() => assert.deepEqual(server.of('startTask').map((p) => p.scenario), ['deliver', 'readiness']));
  absent(screen.queryByRole('menu'), 'the menu, closed once an item was picked');
});

test("embed: a shortcut the page does not handle goes to Claudestrator, for the editor's keybindings; typing does not", () => {
  const before = posted.length;
  fireEvent.keyDown(document.body, { key: 'p', code: 'KeyP', keyCode: 80, metaKey: true, shiftKey: true });
  fireEvent.keyDown(document.body, { key: 'F1', code: 'F1', keyCode: 112 });
  fireEvent.keyDown(document.body, { key: 'r', code: 'KeyR', keyCode: 82 });
  const handled = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true });
  handled.preventDefault();
  document.body.dispatchEvent(handled);
  assert.deepEqual(posted.slice(before), [
    { type: 'claudestrator:keydown', key: 'p', code: 'KeyP', keyCode: 80, ctrlKey: false, metaKey: true, altKey: false, shiftKey: true, repeat: false },
    { type: 'claudestrator:keydown', key: 'F1', code: 'F1', keyCode: 112, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false },
  ]);
});

test("embed: Enter on a card's menu button opens the menu, not the card", async () => {
  const button = screen.getByRole('button', { name: 'ACME-1: Claudestrator' });
  fireEvent.keyDown(button, { key: 'Enter' });
  absent(screen.queryByRole('dialog', { name: 'ACME-1' }), "the card's drawer");
  fireEvent.click(button);
  await screen.findByRole('menu');
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => absent(screen.queryByRole('menu'), 'the menu'));
});

test('embed: a task Claudestrator refuses says why, and shows no run', async () => {
  server.set({ startTask: () => { throw new Refusal('bad_params', 'Claudestrator has no scenario deliver for issues'); } });
  const calls = server.of('startTask').length;
  const started = (): number => screen.queryAllByText(/ACME-1: started in Claudestrator/).length;
  const before = started();
  fireEvent.click(within(await openMenu()).getByText('Start deliver'));
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Start Deliver on ACME-1?' })).getByRole('button', { name: 'Start' }));
  await screen.findByText('Claudestrator has no scenario deliver for issues');
  assert.equal(server.of('startTask').length, calls + 1);
  assert.equal(started(), before, 'no toast of a task started');
  assert.equal(document.querySelector('.toast.bad')?.textContent, 'Claudestrator has no scenario deliver for issues');
});

test('embed: a click on the card itself still opens it', async () => {
  fireEvent.click(screen.getByText('Export invoices'));
  assert.ok(await screen.findByRole('dialog', { name: 'ACME-1' }));
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => absent(screen.queryByRole('dialog', { name: 'ACME-1' }), 'the drawer'));
});
