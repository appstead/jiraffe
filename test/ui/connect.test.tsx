import './dom';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fireEvent, screen, waitFor, within } from '@testing-library/preact';

import { board, card, CONNECTED } from './fixtures';
import { fakeServer, Refusal } from './server';

// No credentials yet: the page asks for them before it shows any board.
const server = fakeServer({
  overview: () => ({ root: '/ws', version: '0.1.0', tools: { claude: false, claudestrator: null }, connection: { site: null, email: null, from: null, me: null }, prefs: null }),
  setPrefs: ({ prefs }) => prefs,
  connect: () => CONNECTED,
  board: ({ source }) => board(source.kind === 'board' && source.id === 9 ? [card('ACME-9', { summary: 'On the team board' })] : []),
  boards: () => [{ id: 9, name: 'Team board', type: 'scrum', project: { key: 'ACME', name: 'Acme' } }],
  runs: () => [],
});
await import('../../src/ui/main');

test('connect: the form sends the site, email and token, and the page goes on to the boards', async () => {
  fireEvent.input(await screen.findByLabelText('Site'), { target: { value: 'acme' } });
  fireEvent.input(screen.getByLabelText('Atlassian account email'), { target: { value: 'me@example.com' } });
  fireEvent.input(screen.getByLabelText(/API token/), { target: { value: 'tok-123456' } });
  assert.ok(screen.getByText('You choose it after you sign in.'), 'what comes after it');
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => assert.deepEqual(server.of('connect'), [{ site: 'acme', email: 'me@example.com', token: 'tok-123456' }]));
  await screen.findByText('As Me Myself. The sign-in stays on this machine.');
  assert.ok(server.calls.every((c) => c.token === 't0k'), 'every call carries the session token');
});

test('connect: nothing kept anywhere yet, nothing is sent; the board picked is shown and kept by the server', async () => {
  assert.deepEqual(server.of('setPrefs'), [], 'no picks to bring over');
  fireEvent.click(await screen.findByText('Team board'));
  await screen.findByText('On the team board');
  await waitFor(() => assert.equal(server.of('setPrefs').length, 1));
  assert.equal(server.of('setPrefs')[0]!.prefs.board, 9);
  assert.equal(localStorage.getItem('jiraffe-prefs'), null, 'not in the browser, whose storage goes with the port');
});

test('connect: a pick the server could not keep says so, and still shows', async () => {
  server.set({ setPrefs: () => { throw new Refusal('io', 'disk full'); } });
  fireEvent.click(screen.getByTitle('Another board'));
  fireEvent.click(await within(await screen.findByRole('menu')).findByText(/Team board/));
  await screen.findByText('Your choice is not kept: disk full');
  assert.ok(screen.getByText('On the team board'));
});
