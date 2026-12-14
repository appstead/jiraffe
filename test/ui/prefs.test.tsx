import './dom';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { screen, waitFor } from '@testing-library/preact';

import { board, card, CONNECTED, prefs } from './fixtures';
import { fakeServer } from './server';

// Picks this browser kept before the server kept them, and a server that has none yet: they are brought over once.
localStorage.setItem('jiraffe-prefs', JSON.stringify({ board: 7, required: ['estimate'], agent: { model: 'opus', effort: 'high' }, scenario: 'deliver' }));
const server = fakeServer({
  overview: () => ({ root: '/ws', version: '0.1.0', tools: { claude: true, claudestrator: null }, connection: CONNECTED, prefs: null }),
  setPrefs: ({ prefs: p }) => p,
  board: ({ source }) => board(source.kind === 'board' && source.id === 7 ? [card('ACME-1', { summary: 'Export invoices' })] : []),
  boards: () => [],
  runs: () => [],
});
await import('../../src/ui/main');

test("prefs: the browser's picks go to a server that has none, once, and leave the browser", async () => {
  await screen.findByText('Export invoices');
  await waitFor(() => assert.equal(localStorage.getItem('jiraffe-prefs'), null));
  assert.deepEqual(server.of('setPrefs'), [{ prefs: prefs({ board: 7, required: ['estimate'], agent: { model: 'opus', effort: 'high' }, scenario: 'deliver' }) }]);
});
