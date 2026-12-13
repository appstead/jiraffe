import './dom';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fireEvent, screen, waitFor } from '@testing-library/preact';

import { board, CONNECTED } from './fixtures';
import { fakeServer } from './server';

// No credentials yet: the page asks for them before it shows any board.
const server = fakeServer({
  overview: () => ({ root: '/ws', version: '0.1.0', tools: { claude: false, claudestrator: null }, connection: { site: null, email: null, from: null, me: null } }),
  connect: () => CONNECTED,
  board: () => board([]),
  boards: () => [],
  runs: () => [],
});
await import('../../src/ui/main');

test('connect: the form sends the site, email and token, and the page goes on to the boards', async () => {
  fireEvent.input(await screen.findByLabelText('Site'), { target: { value: 'acme' } });
  fireEvent.input(screen.getByLabelText('Atlassian account email'), { target: { value: 'me@example.com' } });
  fireEvent.input(screen.getByLabelText(/API token/), { target: { value: 'tok-123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
  await waitFor(() => assert.deepEqual(server.of('connect'), [{ site: 'acme', email: 'me@example.com', token: 'tok-123456' }]));
  await screen.findByText('Pick a board');
  assert.ok(server.calls.every((c) => c.token === 't0k'), 'every call carries the session token');
});
